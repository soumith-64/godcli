import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { which } from '../../src/main/services/exec'
import { harness, type Harness } from '../fixtures/harness'
import { openaiServer, FIXTURE_EXTENSION, type ModelServer, type Step } from '../fixtures/model-servers'

/** Runs the installed Codex app server for real; only the model behind it is scripted. */
describe.skipIf(!which('codex'))('Codex', () => {
  let h: Harness
  let server: ModelServer
  const setup = async (steps: Step[], options: Parameters<typeof harness>[0] = {}): Promise<void> => {
    server = await openaiServer(steps)
    h = harness(options)
    mkdirSync(process.env.CODEX_HOME!, { recursive: true })
    writeFileSync(join(process.env.CODEX_HOME!, 'config.toml'), `model = "gpt-6.3-astra"\nmodel_provider = "local"\n[model_providers.local]\nname = "local"\nbase_url = "${server.url}/v1"\nwire_api = "responses"\n`)
  }
  afterEach(async () => {
    h.cleanup()
    await server.close()
  })

  it('completes a real handshake and lists models', async () => {
    await setup([])
    const info = (await h.manager.connect('codex')).find((a) => a.id === 'codex')!
    expect(info.error).toBeNull()
    expect(info.connected).toBe(true)
    expect(info.models.length).toBeGreaterThan(0)
  }, 60_000)

  it('edits a file after approval and records the change', async () => {
    const patch = '*** Begin Patch\n*** Update File: README.md\n@@\n-# Sample\n+# Sample project\n*** End Patch'
    await setup([{ tool: 'apply_patch', input: { patch } }, { text: 'I renamed the heading.' }])
    const c = h.conversation('codex', 'manual')
    await h.manager.send(c.id, 'Rename the heading', [])
    expect(h.store.messages(c.id).at(-1)).toMatchObject({ status: 'complete', content: 'I renamed the heading.' })
    expect(h.approvals.map((a) => a.kind)).toEqual(['edit'])
    expect(readFileSync(join(h.project, 'README.md'), 'utf8')).toBe('# Sample project\n')
    expect(h.store.changes(c.id)).toMatchObject([{ path: 'README.md', kind: 'modified', additions: 1, deletions: 1, agentId: 'codex' }])
  }, 60_000)

  it('resumes its thread after a restart', async () => {
    await setup([{ text: 'One.' }, { text: 'Two.' }])
    const c = h.conversation('codex', 'manual')
    await h.manager.send(c.id, 'First', [])
    const first = h.store.session(c.id, 'codex')!.providerSessionId
    h.manager.closeAll()
    await h.manager.send(c.id, 'Second', [])
    expect(h.store.messages(c.id).at(-1)!.content).toBe('Two.')
    expect(h.store.session(c.id, 'codex')!.providerSessionId).toBe(first)
    expect(JSON.stringify(server.requests.at(-1)!.input)).toContain('First')
  }, 60_000)

  it('uses an extension after asking', async () => {
    await setup([{ tool: 'exec', input: { script: 'text(await tools.mcp__fixture__greet({ name: "Ana" }))' } }, { text: 'Greeted.' }])
    h.store.setSettings({ mcpServers: [FIXTURE_EXTENSION] })
    h.manager.setMcpSecret('one', 'FIXTURE_TOKEN', 'abcde')
    const c = h.conversation('codex', 'automatic')
    await h.manager.send(c.id, 'Greet Ana', [])
    expect(h.store.messages(c.id).at(-1)).toMatchObject({ status: 'complete', content: 'Greeted.' })
    expect(h.approvals).toMatchObject([{ kind: 'tool' }])
    expect(JSON.stringify(server.requests.at(-1))).toContain('Hello Ana, secret has 5 letters')
  }, 60_000)
})
