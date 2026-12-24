import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { directServer, type DirectStep } from '../fixtures/direct-server'
import { harness, type Harness } from '../fixtures/harness'

const AGENTS = ['gemini-api', 'claude-api', 'openai-api', 'xai-api', 'ollama'] as const

describe('models called directly', () => {
  let h: Harness
  let server: Awaited<ReturnType<typeof directServer>>
  const setup = async (steps: DirectStep[], options: Parameters<typeof harness>[0] = {}): Promise<void> => {
    h = harness(options)
    server = await directServer(steps)
    h.manager.loadAdapters()
    for (const id of AGENTS) if (id !== 'ollama') await h.manager.setApiKey(id, 'test-key-123')
    await h.manager.connect('ollama')
  }
  afterEach(async () => {
    h.cleanup()
    await server.close()
  })
  const last = (id: string) => h.store.messages(id).at(-1)!

  it('connects with only a key, lists usable models and never writes the key in the clear', async () => {
    await setup([])
    const models = Object.fromEntries(h.manager.list().map((a) => [a.id, a.models.map((m) => m.id)]))
    expect(models).toMatchObject({ 'gemini-api': ['gemini-flash-latest'], 'claude-api': ['claude-opus-5-6'], 'openai-api': ['gpt-6', 'gpt-5'], 'xai-api': ['grok-5'], ollama: ['worker:8b'] })
    expect(h.manager.list().filter((a) => a.connected).map((a) => a.id).toSorted()).toEqual([...AGENTS].toSorted())
    expect(h.manager.list().find((a) => a.id === 'claude-api')!.models[0]!.efforts).toEqual(['low', 'medium', 'high', 'max'])
    expect(readFileSync(join(h.dir, 'credentials.json'), 'utf8')).not.toContain('test-key-123')
  })
  it('adds another provider, with a key only where one is needed, and forgets the key with it', async () => {
    await setup([{ text: 'Hi.' }])
    h.store.setSettings({ customProviders: [{ id: 'key:local', name: 'LM Studio', baseUrl: `${server.url}/v1` }] })
    await h.manager.refresh()
    expect((await h.manager.connect('key:local')).find((a) => a.id === 'key:local')).toMatchObject({ installed: true, connected: true, custom: true })
    const c = h.conversation('key:local', 'manual')
    await h.manager.send(c.id, 'hello', [])
    expect(h.store.conversationEvents(c.id).at(-1)!.detail.output).toContain('Choose a model')
    h.store.updateConversation(c.id, { model: 'gpt-5' })
    await h.manager.send(c.id, 'hello', [])
    expect(last(c.id).content).toBe('Hi.')
    expect(server.headers.at(-1)!.authorization).toBeUndefined()
    await h.manager.setApiKey('key:local', 'other-key-456')
    expect(server.headers.at(-1)!.authorization).toBe('Bearer other-key-456')
    h.store.setSettings({ customProviders: [] })
    h.manager.forgetRemovedKeys()
    expect(Object.keys(JSON.parse(readFileSync(join(h.dir, 'credentials.json'), 'utf8')) as object)).not.toContain('key:local')
  })
  it('says so when a key is refused', async () => {
    await setup([])
    const info = (await h.manager.setApiKey('gemini-api', 'wrong-key')).find((a) => a.id === 'gemini-api')!
    expect(info).toMatchObject({ connected: false, auth: 'signed-out', installed: true })
    const c = h.conversation('gemini-api', 'manual')
    await h.manager.send(c.id, 'hello', [])
    expect(last(c.id).status).toBe('error')
    expect(h.store.conversationEvents(c.id).at(-1)!.detail.output).toContain('did not accept the API key')
  })

  it.each(AGENTS)('%s edits a file and runs a command, with approval, and reports usage', async (id) => {
    await setup([
      { tool: 'write_file', input: { path: 'src/hello.txt', content: 'hello\n' } },
      { tool: 'edit_file', input: { path: 'src/hello.txt', old_text: 'hello', new_text: 'goodbye' } },
      { tool: 'run_command', input: { command: 'echo ran && exit 3' } },
      { text: 'Wrote the file. The command failed.' }
    ])
    const c = h.conversation(id, 'manual')
    await h.manager.send(c.id, 'Write a file', [])
    expect(last(c.id)).toMatchObject({ status: 'complete', content: 'Wrote the file. The command failed.' })
    expect(readFileSync(join(h.project, 'src/hello.txt'), 'utf8')).toBe('goodbye\n')
    expect(h.approvals.map((a) => a.kind)).toEqual(['edit', 'edit', 'command'])
    expect(h.store.changes(c.id)).toMatchObject([{ path: 'src/hello.txt', kind: 'added' }])
    const command = h.store.conversationEvents(c.id).find((e) => e.kind === 'command')!
    expect(command).toMatchObject({ status: 'failed', detail: { command: 'echo ran && exit 3' } })
    expect(command.detail.output).toContain('Exit code 3')
    // Every tool result went back to the model.
    expect(JSON.stringify(server.requests.at(-1))).toContain('Exit code 3')
    const usage = h.events.filter((e) => e.event === 'turn:usage').at(-1)!.payload as { usage: { inputTokens: number; outputTokens: number } }
    expect(usage.usage).toMatchObject({ inputTokens: 400, outputTokens: 80 })
  })

  it('returns Google\'s thought signatures unchanged', async () => {
    await setup([{ tool: 'read_file', input: { path: 'README.md' } }, { text: 'Read it.' }])
    await h.manager.send(h.conversation('gemini-api', 'read-only').id, 'Read', [])
    const contents = server.requests[1]!.contents as { role: string; parts: Record<string, unknown>[] }[]
    expect(contents[1]).toEqual({ role: 'model', parts: [{ functionCall: { name: 'read_file', args: { path: 'README.md' } }, thoughtSignature: 'signed-1' }] })
    expect(contents[2]!.parts[0]).toMatchObject({ functionResponse: { name: 'read_file', response: { output: '1\t# Sample\n2\t' } } })
  })
  it('keeps every path inside the project, and credentials out of searches', async () => {
    await setup([
      { tool: 'read_file', input: { path: '../home/secret.txt' } }, { tool: 'write_file', input: { path: '/tmp/neurodesk-escape.txt', content: 'x' } },
      { tool: 'search_text', input: { query: 'hunter2' } }, { tool: 'read_file', input: { path: '.env' } }, { tool: 'nonsense', input: {} }, { text: 'ok' }
    ], { onApproval: () => 'reject' })
    writeFileSync(join(h.home, 'secret.txt'), 'top secret')
    writeFileSync(join(h.project, '.env'), 'PASSWORD=hunter2')
    const c = h.conversation('ollama', 'automatic')
    await h.manager.send(c.id, 'Go', [])
    expect(existsSync('/tmp/neurodesk-escape.txt')).toBe(false)
    const sent = JSON.stringify(server.requests.at(-1))
    expect(sent).not.toContain('top secret')
    expect(sent).not.toContain('PASSWORD')
    expect(sent.match(/outside the project/g)).toHaveLength(2)
    expect(sent).toContain('Nothing matches')
    expect(h.approvals).toMatchObject([{ kind: 'read', risk: 'high' }])
    expect(last(c.id).content).toBe('ok')
  })
  it('cannot change anything in a read-only conversation', async () => {
    await setup([{ tool: 'write_file', input: { path: 'a.txt', content: 'x' } }, { tool: 'run_command', input: { command: 'touch b.txt' } }, { text: 'Could not.' }])
    await h.manager.send(h.conversation('openai-api', 'read-only').id, 'Write', [])
    expect(existsSync(join(h.project, 'a.txt')) || existsSync(join(h.project, 'b.txt'))).toBe(false)
    expect(h.approvals).toHaveLength(0)
  })
  it('stops a running command and everything it started', async () => {
    await setup([{ tool: 'run_command', input: { command: 'sleep 30 & sleep 30; touch late.txt' } }])
    const c = h.conversation('gemini-api', 'manual')
    const turn = h.manager.send(c.id, 'Wait', [])
    await new Promise((r) => setTimeout(r, 700))
    await h.manager.interrupt(c.id)
    await turn
    expect(last(c.id).status).toBe('cancelled')
    expect(server.requests).toHaveLength(1)
  }, 10_000)
  it('keeps the history when the model or permissions change', async () => {
    await setup([{ text: 'First.' }, { text: 'Second.' }])
    const c = h.conversation('openai-api', 'manual')
    await h.manager.send(c.id, 'one', [])
    h.store.updateConversation(c.id, { model: 'gpt-5', permission: 'automatic' })
    await h.manager.send(c.id, 'two', [])
    const { input, model } = server.requests[1] as { input: { role: string }[]; model: string }
    expect(model).toBe('gpt-5')
    expect(input.map((i) => i.role)).toEqual(['user', 'assistant', 'user'])
    expect(JSON.stringify(input)).not.toContain('Handover')
  })
  it('hands over to the chosen agent when a usage limit is reached, once', async () => {
    const limit = { status: 429, body: { error: { code: 429, message: 'You exceeded your current quota.', details: [{ retryDelay: '50s' }] } } }
    await setup([limit, { text: 'Carried on.' }, limit, limit])
    h.store.setSettings({ limitFallback: 'ollama' })
    const c = h.conversation('gemini-api', 'manual')
    await h.manager.send(c.id, 'Build the parser', [])
    expect(h.store.conversation(c.id).agentId).toBe('ollama')
    expect(last(c.id)).toMatchObject({ agentId: 'ollama', status: 'complete', content: 'Carried on.' })
    expect(JSON.stringify(server.requests[1])).toContain('Build the parser')
    h.store.setSettings({ limitFallback: 'gemini-api' })
    await h.manager.send(c.id, 'More', [])
    expect(h.store.conversation(c.id).agentId).toBe('gemini-api')
    expect(server.requests).toHaveLength(4)
    expect(last(c.id).status).toBe('error')
  })
})
