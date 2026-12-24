import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { PATIENCE } from '../../src/main/agents/direct'
import { FreeQuota, nextDay, pacificDay } from '../../src/main/agents/direct/quota'
import { isBrief, isGreeting, isQuick } from '../../src/main/agents/direct/route'
import { directServer, type DirectStep } from '../fixtures/direct-server'
import { harness, type Harness } from '../fixtures/harness'

const AGENTS = ['gemini-api', 'claude-api', 'openai-api', 'xai-api', 'ollama'] as const

describe('models called directly', () => {
  let h: Harness
  let server: Awaited<ReturnType<typeof directServer>>
  const setup = async (steps: DirectStep[], options: Parameters<typeof harness>[0] = {}, google?: string[]): Promise<void> => {
    h = harness(options)
    server = await directServer(steps, google)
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
  const GOOGLE = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-4-argon', 'gemini-3.6-flash', 'gemini-2.5-flash']
  const asked = (): string[] => server.requests.map((r) => /models\/([^:]+):/.exec(r.url as string)![1]!)
  it('loads the model list at launch, so a message makes only its own request', async () => {
    await setup([{ text: 'Hello.' }], {}, GOOGLE)
    const relaunched = h.restart()
    await relaunched.refresh()
    await relaunched.connectAll()
    expect(relaunched.list().find((a) => a.id === 'gemini-api')).toMatchObject({ connected: true, models: { length: 5 } })
    const calls = server.headers.length
    await relaunched.send(h.conversation('gemini-api', 'manual').id, 'hi', [])
    expect(server.headers).toHaveLength(calls + 1)
  })
  it('uses the fastest model for a greeting and the stronger one for work, and says which', async () => {
    await setup([{ text: 'Hello.' }, { text: 'Fixed.' }], {}, GOOGLE)
    const c = h.conversation('gemini-api', 'manual')
    await h.manager.send(c.id, 'hi', [])
    expect(last(c.id)).toMatchObject({ content: 'Hello.', model: 'gemini-3.5-flash-lite' })
    expect(last(c.id).firstWordMs).toBeGreaterThanOrEqual(0)
    await h.manager.send(c.id, 'Fix the login bug', [])
    expect(last(c.id).model).toBe('gemini-3.8-flash')
    expect(asked()).toEqual(['gemini-3.5-flash-lite', 'gemini-3.8-flash'])
  })
  it('does not let a greeting set off a search, but keeps the tools for everything else', async () => {
    await setup([{ text: 'Hello.' }, { text: 'It is a shop.' }], {}, GOOGLE)
    const c = h.conversation('gemini-api', 'manual')
    await h.manager.send(c.id, 'hi', [])
    await h.manager.send(c.id, 'What is this project?', [])
    expect(server.requests[0]).not.toHaveProperty('tools')
    expect(JSON.stringify(server.requests[0]).length).toBeLessThan(600)
    expect(server.requests[1]).toHaveProperty('tools')
  })
  it('lets the full model decide when a quick one wants to change something', async () => {
    await setup([{ tool: 'write_file', input: { path: 'a.txt', content: 'quick' } }, { tool: 'write_file', input: { path: 'a.txt', content: 'full' } }, { text: 'Done.' }], {}, GOOGLE)
    const c = h.conversation('gemini-api', 'manual')
    await h.manager.send(c.id, 'yes please', [])
    expect(readFileSync(join(h.project, 'a.txt'), 'utf8')).toBe('full')
    expect(asked()).toEqual(['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.8-flash'])
    expect(server.requests[1]!.contents).toHaveLength(1)
    expect(h.store.changes(c.id)).toMatchObject([{ path: 'a.txt', kind: 'added' }])
  })
  it('starts small work with little thinking, and thinks as usual for hard work or after a failure', async () => {
    await setup([{ text: 'Made.' }, { text: 'Fixed.' }, { tool: 'run_command', input: { command: 'exit 1' } }, { text: 'It failed.' }], {}, GOOGLE)
    const c = h.conversation('gemini-api', 'manual')
    await h.manager.send(c.id, 'Create a page with a heading', [])
    await h.manager.send(c.id, 'Fix the login bug', [])
    await h.manager.send(c.id, 'Run the counter script', [])
    const levels = server.requests.map((r) => (r.generationConfig as { thinkingConfig: { thinkingLevel: string } } | undefined)?.thinkingConfig.thinkingLevel ?? null)
    expect(levels).toEqual(['LOW', null, 'LOW', null])
  })
  it('knows the files from the start, and runs several calls from one reply in order', async () => {
    await setup([
      { tools: [
        { tool: 'read_file', input: { path: 'README.md' } }, { tool: 'read_file', input: { path: 'missing.txt' } }, { tool: 'write_file', input: { path: 'a.txt', content: 'made' } }, { tool: 'run_command', input: { command: 'cat a.txt' } },
        { tool: 'edit_file', input: { path: 'a.txt', old_text: 'nowhere', new_text: 'x' } }, { tool: 'run_command', input: { command: 'touch late.txt' } }
      ] }, { text: 'Done.' }
    ], {}, GOOGLE)
    await h.manager.send(h.conversation('gemini-api', 'manual').id, 'Create a.txt', [])
    expect(JSON.stringify(server.requests[0]!.systemInstruction)).toContain('README.md')
    const { parts } = (server.requests[1]!.contents as { parts: { functionResponse: { response: { output?: string; error?: string } } }[] }[]).at(-1)!
    expect(parts.map((p) => p.functionResponse.response.output ?? `failed: ${p.functionResponse.response.error}`)).toEqual([
      expect.stringContaining('# Sample'), expect.stringContaining('failed: missing.txt does not exist'), 'Wrote a.txt.', 'made', expect.stringContaining('failed: old_text was not found'), expect.stringContaining('failed: Not run')
    ])
    // A file that could not be read does not hold back the command; an edit that failed does.
    expect(existsSync(join(h.project, 'late.txt'))).toBe(false)
  })
  it('moves on from a silent or busy model, and does not go back to it at once', async () => {
    const patience = { ...PATIENCE }
    Object.assign(PATIENCE, { quick: 200, full: 200 })
    try {
      const busy = { status: 503, body: { error: { code: 503, message: 'This model is overloaded.' } } }
      await setup([{ silent: true }, { text: 'Hello.' }, { text: 'Again.' }, busy, { text: 'Fixed.' }], {}, GOOGLE)
      const c = h.conversation('gemini-api', 'manual')
      const from = Date.now()
      await h.manager.send(c.id, 'hi', [])
      expect(Date.now() - from).toBeLessThan(2000)
      expect(last(c.id)).toMatchObject({ content: 'Hello.', model: 'gemini-3.8-flash', status: 'complete' })
      await h.manager.send(c.id, 'thanks', [])
      await h.manager.send(c.id, 'Fix the bug', [])
      expect(last(c.id)).toMatchObject({ content: 'Fixed.', model: 'gemini-3.6-flash' })
      expect(asked()).toEqual(['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.8-flash', 'gemini-3.8-flash', 'gemini-3.6-flash'])
      expect(h.logs().join('\n')).toContain('did not answer in time')
    } finally {
      Object.assign(PATIENCE, patience)
    }
  })
  it('counts free requests, warns at 50, 85 and 90%, moves to the next model and then stops', async () => {
    await setup([], {}, ['gemini-3.8-flash'])
    h.store.setSettings({ freeLimit: { on: true, flash: 20, lite: 500 }, limitFallback: null })
    const count = (n: number): void => h.store.setRequests('gemini-api', pacificDay(Date.now()), 'gemini-3.8-flash', n)
    const c = h.conversation('gemini-api', 'manual')
    const notices = (): string[] => h.events.filter((e) => e.event === 'notice').map((e) => (e.payload as { text: string }).text)
    for (const [used, said] of [[8, 0], [9, 1], [10, 1], [16, 2], [17, 3], [19, 4]] as const) {
      count(used)
      await h.manager.send(c.id, 'hi', [])
      // One minute's limit is tested on its own below.
      ;(h.manager as unknown as { googleQuota: { recent: Map<string, number[]> } }).googleQuota.recent.clear()
      expect(notices(), String(used)).toHaveLength(said)
    }
    expect(notices().slice(0, 3).map((t) => /\d+%/.exec(t)![0])).toEqual(['50%', '85%', '90%'])
    expect(h.manager.list().find((a) => a.id === 'gemini-api')!.freeUse).toMatchObject([{ used: 20, limit: 20 }])
    const sent = server.requests.length
    await h.manager.send(c.id, 'hi', [])
    expect(server.requests).toHaveLength(sent)
    expect(h.store.conversationEvents(c.id).findLast((e) => e.kind === 'error')).toMatchObject({ title: 'Today\'s free limit is over', detail: { freeLimitOver: true } })
    // Paying lifts the limit.
    h.store.setSettings({ freeLimit: { on: false, flash: 20, lite: 500 } })
    await h.manager.send(c.id, 'hi', [])
    expect(last(c.id).status).toBe('complete')
  })
  it('believes Google when it says the day is used up, and uses the next model', async () => {
    const day = { status: 429, body: { error: { code: 429, message: 'You exceeded your current quota.', details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier', quotaValue: '20' }] }, { retryDelay: '31000s' }] } } }
    await setup([day, { text: 'Fixed.' }, { text: 'More.' }], {}, GOOGLE)
    const c = h.conversation('gemini-api', 'manual')
    await h.manager.send(c.id, 'Fix the bug', [])
    await h.manager.send(c.id, 'Fix another bug', [])
    expect(asked()).toEqual(['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.6-flash'])
  })
  it('lets another model answer when the chosen one is busy, says so, and keeps the choice', async () => {
    const patience = { ...PATIENCE }
    PATIENCE.full = PATIENCE.last = 200
    try {
      await setup([{ silent: true }, { text: 'Hello.' }, { silent: true }], {}, GOOGLE)
      const c = h.conversation('gemini-api', 'manual')
      h.store.updateConversation(c.id, { model: 'gemini-4-argon', effort: 'low' })
      h.store.setSettings({ limitFallback: null })
      await h.manager.send(c.id, 'hi', [])
      expect(asked()[0]).toBe('gemini-4-argon')
      expect(asked()).toHaveLength(2)
      expect(asked()[1]).not.toBe('gemini-4-argon')
      expect(server.requests[0]).toMatchObject({ generationConfig: { thinkingConfig: { thinkingLevel: 'LOW' } } })
      expect(last(c.id)).toMatchObject({ status: 'complete', content: 'Hello.' })
      expect(h.events.some((e) => e.event === 'notice' && /cannot answer just now, so .* is answering/.test((e.payload as { text: string }).text))).toBe(true)
      expect(h.store.conversation(c.id).model).toBe('gemini-4-argon')
      // Without the setting, only the chosen model is asked.
      h.store.setSettings({ switchWhenBusy: false })
      await h.manager.send(c.id, 'hi again', [])
      expect(asked().slice(2)).toEqual(['gemini-4-argon'])
      expect(last(c.id).status).toBe('error')
      expect(h.store.conversationEvents(c.id).findLast((e) => e.kind === 'error')!.detail.output).toContain('did not answer in time')
    } finally {
      Object.assign(PATIENCE, patience)
    }
  })
  it('runs commands without asking when allowed, and leaves a web server running for the preview', async () => {
    const serve = `node -e "require('http').createServer((q,s)=>s.end('up')).listen(0,'127.0.0.1',function(){console.log('Ready on http://127.0.0.1:'+this.address().port+'/')})"`
    await setup([{ tool: 'run_command', input: { command: serve, background: true } }, { text: 'It is running.' }, { tool: 'run_command', input: { command: 'rm -rf build' } }, { text: 'Done.' }])
    const c = h.conversation('gemini-api', 'full')
    expect(h.store.conversation(c.id).permission).toBe('full')
    await h.manager.send(c.id, 'Start the server', [])
    expect(h.approvals).toEqual([])
    const { url } = h.events.find((e) => e.event === 'preview:url')!.payload as { url: string }
    expect(await (await fetch(url)).text()).toBe('up')
    const running = h.manager.processes().find((p) => p.kind === 'server')!
    expect(running.url).toBe(url)
    await h.manager.send(c.id, 'Clean up', [])
    expect(h.approvals.map((a) => a.risk)).toEqual(['high'])
    h.manager.servers.stop(running.id)
    await expect.poll(() => h.manager.processes().some((p) => p.kind === 'server')).toBe(false)
    await expect(fetch(url)).rejects.toThrow()
    h.store.updateConversation(c.id, { permission: 'manual' })
    expect(h.store.conversation(c.id).permission).toBe('manual')
  })
  it('uses only free OpenRouter models by itself, best for code first, and moves on when one is busy', async () => {
    const busy = { status: 429, body: { error: { code: 429, message: 'Rate limited upstream' } } }
    await setup([busy, { text: 'Hello.' }])
    await h.manager.setApiKey('openrouter-api', 'router-key-123')
    expect(h.manager.list().find((a) => a.id === 'openrouter-api')!.models.map((m) => [m.id, m.description])).toEqual([['b/coder:free', 'Free'], ['a/chat:free', 'Free'], ['big/paid', 'Paid']])
    const c = h.conversation('openrouter-api', 'manual')
    await h.manager.send(c.id, 'hi', [])
    expect(server.requests.map((r) => r.model)).toEqual(['b/coder:free', 'a/chat:free'])
    expect(last(c.id).content).toBe('Hello.')
  })
  it('downloads a local model with the progress Ollama reports, and says why one cannot be had', async () => {
    await setup([])
    h.manager.local.pull('worker:8b')
    await expect.poll(() => h.manager.local.list()).toEqual([])
    const seen = h.events.filter((e) => e.event === 'local:pulls').flatMap((e) => e.payload as { model: string; done: number; total: number }[])
    expect(seen[0]).toMatchObject({ model: 'worker:8b' })
    h.manager.local.pull('missing:1b')
    await expect.poll(() => h.manager.local.list()[0]?.error).toContain('file does not exist')
    h.manager.local.cancel('missing:1b')
    expect(h.manager.local.list()).toEqual([])
  })
  it('lets local models answer one after another, and the next goes on when one is stopped', async () => {
    await setup([{ silent: true }, { text: 'Second.' }])
    const [a, b] = [h.conversation('ollama', 'manual'), h.conversation('ollama', 'manual')]
    const first = h.manager.send(a.id, 'one', [])
    await expect.poll(() => server.requests.length).toBe(1)
    const second = h.manager.send(b.id, 'two', [])
    await new Promise((r) => setTimeout(r, 150))
    expect(server.requests).toHaveLength(1)
    await h.manager.interrupt(a.id)
    await Promise.all([first, second])
    expect(last(b.id).content).toBe('Second.')
  })
  it('connects what is ready when the app opens, except what the person disconnected', async () => {
    await setup([])
    h.manager.disconnect('xai-api')
    const again = h.restart()
    await again.refresh()
    await again.connectAll()
    const connected = again.list().filter((a) => a.connected).map((a) => a.id)
    expect(connected).toEqual(expect.arrayContaining(['gemini-api', 'claude-api', 'openai-api', 'ollama']))
    expect(connected).not.toContain('xai-api')
    await again.connect('xai-api')
    expect(h.store.settings().disconnected).toEqual([])
    again.closeAll()
  })
  it('stops asking about commands in a conversation once the person allows them all', async () => {
    await setup([{ tool: 'run_command', input: { command: 'echo one > a.txt' } }, { tool: 'run_command', input: { command: 'echo two > b.txt' } }, { tool: 'run_command', input: { command: 'rm -rf build' } }, { text: 'Done.' }], { onApproval: () => 'commands' })
    const c = h.conversation('gemini-api', 'manual')
    await h.manager.send(c.id, 'Go', [])
    expect(h.approvals.map((a) => a.risk)).toEqual(['normal', 'high'])
    expect(last(c.id).status).toBe('complete')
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

describe('choosing and counting', () => {
  it('tells conversation from work', () => {
    for (const text of ['hi', 'Thanks!', 'What is a closure?', 'Why is the sky blue?', 'Explain how this project works']) expect(isQuick(text), text).toBe(true)
    for (const text of ['Fix the login bug', 'What does server.ts do?', 'add dark mode', 'Refactor `parse()`', 'word '.repeat(60)]) expect(isQuick(text), text).toBe(false)
  })
  it('tells small work from hard work', () => {
    for (const text of ['Create a file palindrome.cpp that checks a sentence', 'add a button to index.html']) expect(isBrief(text), text).toBe(true)
    for (const text of ['fix the login bug', 'why does this fail', 'Refactor the store', 'review my project', 'x'.repeat(301)]) expect(isBrief(text), text).toBe(false)
  })
  it('knows a greeting from an answer that may mean go ahead', () => {
    for (const text of ['hi', 'Hiii!', 'hey there', 'Hello, how are you?', 'thanks a lot!', 'Good morning', 'what’s up']) expect(isGreeting(text), text).toBe(true)
    for (const text of ['ok', 'yes', 'thanks, now do the next one', 'hi, what is this project?', 'high', 'sure', '']) expect(isGreeting(text), text).toBe(false)
  })
  it('keeps inside the limit for one minute, and starts again at midnight in California', () => {
    let now = Date.parse('2026-12-24T12:00:00Z')
    const counts = new Map<string, number>()
    const quota = new FreeQuota('g', { requests: (_, day) => [...counts].filter(([k]) => k.startsWith(day)).map(([k, requests]) => ({ model: k.slice(11), requests })), setRequests: (_, day, model, n) => void counts.set(`${day} ${model}`, n) }, () => ({ on: true, flash: 6, lite: 500 }), () => {}, () => now)
    for (let i = 0; i < 5; i++) {
      quota.count('gemini-3.8-flash', 'Flash')
      now += 1000
    }
    expect(quota.wait('gemini-3.8-flash')).toBe(55_000)
    expect(quota.wait('gemini-3.5-flash-lite')).toBe(0)
    now += 55_000
    expect(quota.wait('gemini-3.8-flash')).toBe(0)
    quota.count('gemini-3.8-flash', 'Flash')
    expect(quota.spent('gemini-3.8-flash')).toBe(true)
    expect(new Date(nextDay(now)).toISOString()).toBe('2026-12-25T08:00:00.000Z')
    now = nextDay(now)
    expect(quota.spent('gemini-3.8-flash')).toBe(false)
  })
})
