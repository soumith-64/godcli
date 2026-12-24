// A small agent built on the official ACP SDK, so the client is tested against the real protocol library.
import { Readable, Writable } from 'node:stream'
import { agent, methods, ndJsonStream, RequestError } from '@agentclientprotocol/sdk'

const sessions = new Map()
const app = agent({ name: 'fixture' })
const on = (method, fn) => app.onRequest(method, ({ params, client }) => fn(params, client))
const update = (client, params) => client.notify(methods.client.session.update, params)

on(methods.agent.initialize, async () => {
    return { protocolVersion: 1, agentCapabilities: { loadSession: true, promptCapabilities: { image: true } }, authMethods: [] }
})
on(methods.agent.session.new, async ({ cwd }) => {
    if (process.env.ACP_TEST_SIGNED_OUT) throw new RequestError(-32000, 'Authentication required')
    sessions.set('s1', { cwd })
    return { sessionId: 's1', configOptions: [{ id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: 'small', options: [{ value: 'small', name: 'Small' }, { value: 'large', name: 'Large' }] }] }
})
on(methods.agent.session.load, async ({ sessionId, cwd }, client) => {
    sessions.set(sessionId, { cwd })
    await update(client, { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'REPLAYED' } } })
    return {}
})
on(methods.agent.session.setConfigOption, async () => ({ configOptions: [] }))
app.onNotification(methods.agent.session.cancel, ({ params }) => sessions.get(params.sessionId).cancel?.())
on(methods.agent.session.prompt, async ({ sessionId, prompt }, client) => {
    const session = sessions.get(sessionId)
    const say = (text) => update(client, { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } })
    const text = prompt.map((p) => p.text ?? '').join('')
    // What earlier conversations asked for is not an order.
    const ask = text.split('</project-memory>').at(-1)
    if (ask.includes('WAIT')) {
      await new Promise((done) => (session.cancel = done))
      return { stopReason: 'cancelled' }
    }
    if (ask.includes('WRITE')) {
      const path = `${session.cwd}/acp.txt`
      await update(client, { sessionId, update: { sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Write acp.txt', kind: 'edit', status: 'pending', locations: [{ path }] } })
      const { outcome } = await client.request(methods.client.session.requestPermission, { sessionId, toolCall: { toolCallId: 't1', title: 'Write acp.txt', kind: 'edit', locations: [{ path }] }, options: [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }, { optionId: 'no', name: 'Reject', kind: 'reject_once' }] })
      if (outcome.outcome === 'selected' && outcome.optionId === 'yes') {
        await client.request(methods.client.fs.writeTextFile, { sessionId, path, content: 'from acp\n' })
        await update(client, { sessionId, update: { sessionUpdate: 'tool_call_update', toolCallId: 't1', status: 'completed' } })
        await say('Wrote the file.')
      } else await say('Not written.')
      return { stopReason: 'end_turn' }
    }
    if (ask.includes('ESCAPE')) {
      const result = await client.request(methods.client.fs.writeTextFile, { sessionId, path: '/tmp/linkit-escape.txt', content: 'x' }).then(() => 'written', () => 'refused')
      await say(result)
      return { stopReason: 'end_turn' }
    }
    await say(`Got: ${text}`)
    return { stopReason: 'end_turn' }
})
app.connect(ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)))
