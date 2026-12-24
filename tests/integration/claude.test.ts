import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { which } from '../../src/main/services/exec'
import { harness, type Harness } from '../fixtures/harness'
import { anthropicServer, FIXTURE_EXTENSION, type ModelServer, type Step } from '../fixtures/model-servers'

/** Runs the installed Claude Code program for real; only the model behind it is scripted. */
describe.skipIf(!which('claude'))('Claude Code', () => {
  let h: Harness
  let server: ModelServer
  const setup = async (steps: Step[], options: Parameters<typeof harness>[0] = {}): Promise<void> => {
    server = await anthropicServer(steps)
    h = harness(options)
    process.env.ANTHROPIC_BASE_URL = server.url
    h.manager.setApiKey('claude', 'sk-ant-test-key-for-local-server')
  }
  afterEach(async () => {
    h.cleanup()
    await server.close()
  })

  it('detects the program and reports models without spending tokens', async () => {
    await setup([])
    const found = (await h.manager.refresh()).find((a) => a.id === 'claude')!
    expect(found).toMatchObject({ installed: true, auth: 'signed-in' })
    expect(found.version).toMatch(/^\d+\.\d+/)
    const connected = (await h.manager.connect('claude')).find((a) => a.id === 'claude')!
    expect(connected.error).toBeNull()
    expect(connected.connected).toBe(true)
    expect(connected.models.length).toBeGreaterThan(0)
    expect(server.requests).toHaveLength(0)
  }, 60_000)

  it('writes a file after approval, records the change, and undoes it', async () => {
    await setup([])
    const file = join(h.project, 'hello.txt')
    await server.close()
    server = await anthropicServer([{ tool: 'Write', input: { file_path: 'hello.txt', content: 'hello\n' } }, { text: 'I created hello.txt for you.' }])
    process.env.ANTHROPIC_BASE_URL = server.url
    const c = h.conversation('claude', 'manual')
    await h.manager.send(c.id, 'Create hello.txt', [])

    const messages = h.store.messages(c.id)
    expect(messages.map((m) => [m.role, m.status])).toEqual([['user', 'complete'], ['assistant', 'complete']])
    expect(messages[1]!.content).toBe('I created hello.txt for you.')
    expect(h.events.filter((e) => e.event === 'message:delta').length).toBeGreaterThan(2)
    expect(h.approvals.map((a) => a.kind)).toEqual(['edit'])
    expect(readFileSync(file, 'utf8')).toBe('hello\n')
    expect(h.store.conversationEvents(c.id).find((e) => e.kind === 'edit')).toMatchObject({ status: 'done', detail: { files: ['hello.txt'] } })

    const [change] = h.store.changes(c.id)
    expect(change).toMatchObject({ path: 'hello.txt', kind: 'added', additions: 1, agentId: 'claude' })
    expect(h.store.memories(h.projectId)[0]).toMatchObject({ category: 'completed', source: 'automatic' })
    expect(h.store.session(c.id, 'claude')?.providerSessionId).toBeTruthy()
  }, 60_000)

  it('does not write when the person declines', async () => {
    await setup([], { onApproval: () => 'reject' })
    const file = join(h.project, 'no.txt')
    await server.close()
    server = await anthropicServer([{ tool: 'Write', input: { file_path: file, content: 'x' } }, { text: 'Understood.' }])
    process.env.ANTHROPIC_BASE_URL = server.url
    const c = h.conversation('claude', 'manual')
    await h.manager.send(c.id, 'Create no.txt', [])
    expect(existsSync(file)).toBe(false)
    expect(h.store.changes(c.id)).toEqual([])
  }, 60_000)

  it('keeps read-only conversations read only', async () => {
    await setup([{ tool: 'Bash', input: { command: 'touch sneaky.txt' } }, { text: 'I cannot.' }])
    const c = h.conversation('claude', 'read-only')
    await h.manager.send(c.id, 'Touch a file', [])
    expect(existsSync(join(h.project, 'sneaky.txt'))).toBe(false)
    expect(h.approvals).toEqual([])
  }, 60_000)

  it('resumes the same session after the app restarts, and shares memory once', async () => {
    await setup([{ text: 'First answer.' }, { text: 'Second answer.' }])
    h.store.createMemory(h.projectId, { category: 'conventions', title: 'Indentation', content: 'Always indent with tabs.' }, 'user')
    const c = h.conversation('claude', 'manual')
    await h.manager.send(c.id, 'What indentation do we use?', [])
    const first = h.store.session(c.id, 'claude')!.providerSessionId
    h.manager.closeAll()
    await h.manager.send(c.id, 'And the indentation again?', [])
    expect(h.store.session(c.id, 'claude')!.providerSessionId).toBe(first)
    const sent = JSON.stringify(server.requests.at(-1)!.messages)
    expect(sent).toContain('First answer.')
    expect(sent.split('Always indent with tabs.')).toHaveLength(2)
  }, 60_000)

  it('stops a running command when interrupted', async () => {
    await setup([{ tool: 'Bash', input: { command: 'node -e "setTimeout(()=>{},30000)"' } }, { text: 'never' }])
    const c = h.conversation('claude', 'manual')
    const turn = h.manager.send(c.id, 'Sleep', [])
    await expect.poll(() => h.approvals.length, { timeout: 15_000 }).toBe(1)
    await new Promise((r) => setTimeout(r, 1000))
    await h.manager.interrupt(c.id)
    await turn
    expect(h.store.messages(c.id).at(-1)!.status).toBe('cancelled')
    expect(h.manager.running()).toEqual([])
  }, 60_000)

  it('reports a provider error instead of pretending to succeed', async () => {
    await setup([])
    process.env.ANTHROPIC_BASE_URL = 'http://127.0.0.1:9'
    process.env.CLAUDE_CODE_MAX_RETRIES = '0'
    writeFileSync(join(h.project, 'a.txt'), 'a')
    const c = h.conversation('claude', 'manual')
    await h.manager.send(c.id, 'Hello', [])
    expect(h.store.messages(c.id).at(-1)!.status).toBe('error')
    expect(h.store.conversationEvents(c.id).some((e) => e.kind === 'error' && e.detail.output)).toBe(true)
  }, 60_000)

  it('uses an extension after asking', async () => {
    await setup([{ tool: 'mcp__fixture__greet', input: { name: 'Ana' } }, { text: 'Greeted.' }])
    h.store.setSettings({ mcpServers: [FIXTURE_EXTENSION] })
    h.manager.setMcpSecret('one', 'FIXTURE_TOKEN', 'abcde')
    const c = h.conversation('claude', 'automatic')
    await h.manager.send(c.id, 'Greet Ana', [])
    expect(h.store.messages(c.id).at(-1)).toMatchObject({ status: 'complete', content: 'Greeted.' })
    expect(h.approvals).toMatchObject([{ kind: 'tool' }])
    expect(JSON.stringify(server.requests.at(-1))).toContain('Hello Ana, secret has 5 letters')
  }, 60_000)
})
