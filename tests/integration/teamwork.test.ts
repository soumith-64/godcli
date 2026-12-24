import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { importInstructions } from '../../src/main/services/instructions'
import { directServer, type DirectStep } from '../fixtures/direct-server'
import { harness, type Harness } from '../fixtures/harness'
import { FIXTURE_EXTENSION, type ModelServer } from '../fixtures/model-servers'

/** Separate copies, roles, rules and extensions, driven through a scripted local model. */
describe('Working together', () => {
  let h: Harness
  let server: ModelServer
  const setup = async (steps: DirectStep[]): Promise<void> => {
    server = await directServer(steps)
    h = harness()
    process.env.OLLAMA_HOST = server.url
    h.manager.loadAdapters()
  }
  const file = (name: string): string => join(h.project, name)
  afterEach(async () => {
    h.cleanup()
    await server.close()
  })

  it('works in a separate copy and only then brings the changes over, as a step that can be undone', async () => {
    await setup([{ tool: 'write_file', input: { path: 'new.txt', content: 'from the copy\n' } }, { tool: 'edit_file', input: { path: 'README.md', old_text: '# Sample', new_text: '# Copy' } }, { text: 'Done in the copy.' }])
    const c = await h.manager.isolate(h.conversation('ollama', 'automatic').id)
    await h.manager.send(c.id, 'Add a file', [])
    expect(existsSync(file('new.txt'))).toBe(false)
    expect(readFileSync(file('README.md'), 'utf8')).toBe('# Sample\n')
    expect(h.memory.list(h.projectId)).toEqual([])
    expect(h.store.changes(c.id).every((x) => x.inCopy)).toBe(true)
    expect((await h.manager.copyChanges(c.id)).map((x) => [x.path, x.kind])).toEqual([['README.md', 'modified'], ['new.txt', 'added']])
    expect(await h.manager.copyDiff(c.id, 'README.md')).toMatchObject({ before: '# Sample\n', after: '# Copy\n' })

    // The person changed the same file meanwhile, so nothing is written until they choose.
    writeFileSync(file('README.md'), '# Mine\n')
    expect(await h.manager.applyCopy(c.id, false)).toEqual({ ok: false, conflicts: ['README.md'], files: 1 })
    expect(existsSync(file('new.txt'))).toBe(false)
    expect(await h.manager.applyCopy(c.id, true)).toEqual({ ok: true, files: 1 })
    expect(readFileSync(file('new.txt'), 'utf8')).toBe('from the copy\n')
    expect(readFileSync(file('README.md'), 'utf8')).toBe('# Mine\n')
    expect((await h.manager.copyChanges(c.id)).map((x) => x.path)).toEqual(['README.md'])
    const applied = h.store.changes(c.id).filter((x) => !x.inCopy)
    expect(applied).toMatchObject([{ path: 'new.txt', kind: 'added' }])
    expect(h.memory.list(h.projectId)).toHaveLength(1)

    await h.manager.forget(c.id)
    expect(existsSync(c.workspace!)).toBe(false)
  })

  it('gives one prompt to several agents without letting them meet', async () => {
    await setup([{ text: 'Same answer.' }, { text: 'Same answer.' }])
    const made = await h.manager.compare(h.projectId, 'Explain the project', [{ agentId: 'ollama', model: null }, { agentId: 'ollama', model: null }])
    expect(new Set(made.map((c) => c.workspace)).size).toBe(2)
    expect(new Set(made.map((c) => c.groupId)).size).toBe(1)
    while (h.manager.running().length) await new Promise((r) => setTimeout(r, 20))
    for (const c of made) expect(h.store.messages(c.id).at(-1)).toMatchObject({ status: 'complete', content: 'Same answer.' })
  })

  it('gives the role once, and a read-only role cannot edit', async () => {
    await setup([{ tool: 'write_file', input: { path: 'x.txt', content: 'x' } }, { text: 'I may not.' }, { text: 'Again.' }])
    const c = h.conversation('ollama', 'automatic')
    h.store.updateConversation(c.id, { role: 'reviewer' })
    await h.manager.send(c.id, 'Look at this', [])
    await h.manager.send(c.id, 'And this', [])
    expect(existsSync(file('x.txt'))).toBe(false)
    expect(h.approvals).toEqual([])
    expect(JSON.stringify(server.requests.at(-1)).split('Your role in this conversation is Reviewer').length).toBe(2)
  })

  it('offers extension tools, asks before using one, and passes on its secret', async () => {
    await setup([{ tool: 'mcp__fixture__greet', input: { name: 'Ana' } }, { text: 'Greeted.' }, { text: 'Read only.' }])
    h.store.setSettings({ mcpServers: [FIXTURE_EXTENSION] })
    h.manager.setMcpSecret('one', 'FIXTURE_TOKEN', 'abcde')
    expect(await h.manager.testMcp('one')).toEqual(['greet'])
    const c = h.conversation('ollama', 'automatic')
    await h.manager.send(c.id, 'Greet Ana', [])
    expect(h.approvals).toMatchObject([{ kind: 'tool', title: 'Use fixture: greet' }])
    expect(JSON.stringify(server.requests.at(-1))).toContain('Hello Ana, secret has 5 letters')
    expect(readFileSync(join(h.dir, 'credentials.json'), 'utf8')).not.toContain('abcde')

    h.store.updateConversation(c.id, { permission: 'read-only' })
    await h.manager.send(c.id, 'Again', [])
    expect(JSON.stringify(server.requests.at(-1)!.tools)).not.toContain('mcp__')
    h.store.setSettings({ mcpServers: [] })
    h.manager.forgetRemovedKeys()
    expect(h.manager.mcpSecrets()).toEqual([])
  })

  it('follows the rules the person wrote', async () => {
    await setup([{ tool: 'run_command', input: { command: 'echo a > a.txt' } }, { tool: 'run_command', input: { command: 'node --version' } }, { tool: 'run_command', input: { command: 'touch b.txt' } }, { text: 'Done.' }])
    h.store.setSettings({ permissionRules: { allow: ['node --version'], block: ['touch'], folders: [] } })
    const c = h.conversation('ollama', 'manual')
    await h.manager.send(c.id, 'Run things', [])
    expect(h.approvals.map((a) => a.detail)).toEqual(['echo a > a.txt'])
    expect(existsSync(file('b.txt'))).toBe(false)
  })

  it('sends the text of a document, and keeps it with the message', async () => {
    await setup([{ text: 'Read it.' }])
    const c = h.conversation('ollama', 'manual')
    await h.manager.send(c.id, 'Summarise', [{ name: 'notes.pdf', mime: 'text/plain', data: Buffer.from('Quarterly numbers').toString('base64') }])
    expect(JSON.stringify(server.requests.at(-1))).toContain('Quarterly numbers')
    const [message] = h.store.messages(c.id)
    expect(message).toMatchObject({ content: 'Summarise', attachments: [{ name: 'notes.pdf' }] })
  })

  it('asks again when a model ends without a word, and says so when it does it twice', async () => {
    await setup([{ text: '' }, { text: 'Hello.' }, { text: '' }, { text: '' }])
    const c = h.conversation('ollama', 'manual')
    expect(await h.manager.send(c.id, 'Explain the project', [])).toMatchObject({ status: 'complete', answer: 'Hello.' })
    expect(server.requests.at(-1)!.messages).toEqual(server.requests.at(-2)!.messages)
    expect(await h.manager.send(c.id, 'And the tests?', [])).toMatchObject({ status: 'error' })
    expect(JSON.stringify([h.store.messages(c.id).at(-1), h.store.conversationEvents(c.id)])).toContain('empty answer twice')
  })

  it('finds memories by meaning, and by words when the model is not there', async () => {
    await setup([{ text: 'One.' }, { text: 'Two.' }])
    h.memory.create(h.projectId, { category: 'design', title: 'Palette', content: 'Everything is teal' }, 'user')
    h.memory.create(h.projectId, { category: 'database', title: 'Storage', content: 'We use SQLite with a strict schema' }, 'user')
    h.store.setSettings({ embeddingModel: 'embedder' })
    const c = h.conversation('ollama', 'manual')
    await h.manager.send(c.id, 'Which colour is right?', [])
    expect(JSON.stringify(server.requests.at(-1))).toContain('Everything is teal')
    // The other one is only in the summary of the project.
    expect(h.store.conversationEvents(c.id).find((e) => e.kind === 'memory')!.detail.notes!.map((n) => n.title)).toEqual(['Palette'])
  })

  it('imports instruction files by section and updates them the next time', async () => {
    await setup([])
    writeFileSync(file('AGENTS.md'), '# App\nA small example used in tests.\n\n## Architecture\nOne process, one window.\n\n```md\n## not a heading\n```\n\n## Style\nTabs are two spaces wide.\n')
    expect(await importInstructions(h.memory, h.projectId, h.project)).toEqual({ files: ['AGENTS.md'], added: 3, updated: 0 })
    expect(h.memory.list(h.projectId).find((m) => m.title === 'AGENTS.md: Architecture')).toMatchObject({ category: 'architecture', source: 'import', content: expect.stringContaining('not a heading') })
    writeFileSync(file('AGENTS.md'), readFileSync(file('AGENTS.md'), 'utf8').replace('two spaces', 'four spaces'))
    expect(await importInstructions(h.memory, h.projectId, h.project)).toEqual({ files: ['AGENTS.md'], added: 0, updated: 1 })
  })
})
