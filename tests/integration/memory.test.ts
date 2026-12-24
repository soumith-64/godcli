import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { condense, memoryGuide, statedMemory, turnMemory } from '../../src/main/services/memory'
import { newMemory, parseMemories, ProjectMemory, renderMemories } from '../../src/main/services/project-memory'
import { directServer, type DirectStep } from '../fixtures/direct-server'
import { harness, type Harness } from '../fixtures/harness'

describe('shared memory in the project folder', () => {
  let h: Harness
  let server: Awaited<ReturnType<typeof directServer>> | null = null
  const file = (path: string): string => join(h.project, '.linkit', path)
  const memoryText = (): string => readFileSync(file('MEMORY.md'), 'utf8')
  const history = (): string[] => readdirSync(file('history')).toSorted().map((f) => readFileSync(file(`history/${f}`), 'utf8'))
  const serve = async (steps: DirectStep[]): Promise<void> => {
    server = await directServer(steps)
    h.manager.loadAdapters()
    for (const id of ['gemini-api', 'openai-api']) await h.manager.setApiKey(id, 'test-key-123')
  }
  const sent = (): string => JSON.stringify(server!.requests.at(-1))
  beforeEach(() => { h = harness() })
  afterEach(async () => {
    h.cleanup()
    await server?.close()
    server = null
  })

  it('is ready as soon as a project is opened, and stays out of Git and of the undo history', async () => {
    execFileSync('git', ['init', '-q'], { cwd: h.project })
    h.manager.adoptProject(h.projectId)
    expect(memoryText()).toContain('# Project memory')
    expect(execFileSync('git', ['status', '--porcelain'], { cwd: h.project }).toString()).toBe('?? README.md\n')
    await serve([{ tool: 'write_file', input: { path: 'a.txt', content: 'a' } }, { text: 'Done.' }])
    const c = h.conversation('gemini-api', 'manual')
    await h.manager.send(c.id, 'Write a.txt', [])
    expect(h.store.changes(c.id).map((f) => f.path)).toEqual(['a.txt'])
    expect(memoryText()).toContain('### Write a.txt')
  })

  it('does nothing by itself when it is switched off', () => {
    h.store.setSettings({ automaticMemory: false })
    h.manager.adoptProject(h.projectId)
    expect(existsSync(join(h.project, '.linkit'))).toBe(false)
  })

  it('writes down whole conversations, and gives another agent what it needs without being asked', async () => {
    await serve([{ text: 'Noted.' }, { text: 'It is a shop.' }, { text: 'Use pnpm.' }])
    const first = h.conversation('gemini-api', 'manual')
    await h.manager.send(first.id, 'Always use pnpm for packages. My key is sk-abcdefghijklmnopqrstuvwx', [])
    await h.manager.send(first.id, 'What is this project?', [])
    const [text] = history()
    for (const part of ['Always use pnpm', '**Gemini**', 'Noted.', 'What is this project?', 'It is a shop.']) expect(text).toContain(part)
    expect(text + memoryText()).not.toContain('sk-abcdef')
    expect(statSync(h.store.db.path).size).toBeGreaterThan(0)
    expect(h.store.db.get('SELECT count(*) AS n FROM memories')!.n).toBe(0)

    await h.manager.send(h.conversation('openai-api', 'manual').id, 'How do I install the packages?', [])
    expect(sent()).toContain('Always use pnpm for packages.')
    expect(sent()).toContain('.linkit/history')
  })

  it('brings a new agent up to date in a few hundred tokens, however much there is', async () => {
    await serve([{ text: 'A palindrome reads the same both ways. Use two pointers.' }, { text: 'Carrying on.' }])
    const talk = h.conversation('gemini-api', 'manual')
    await h.manager.send(talk.id, 'What is a palindrome?', [])
    h.memory.create(h.projectId, { category: 'preferences', title: 'Always use pnpm', content: 'Always use pnpm.' }, 'user')
    for (let i = 0; i < 60; i++) {
      const note = turnMemory(`Build part ${i}`, `Part ${i} works. ${'Many more details follow here. '.repeat(30)}`, [{ path: `src/part-${i}.ts`, kind: 'added' }], [])!
      h.memory.edit(h.projectId, (all) => all.push({ ...newMemory(h.projectId, note, 'automatic', 'codex', `c-${i}`), updatedAt: Date.now() + i * 1000 }))
    }
    const c = h.conversation('openai-api', 'manual')
    await h.manager.send(c.id, 'Carry on where the last one stopped', [])
    const block = /<project-memory>.*?<\/project-memory>/.exec(sent())![0]
    for (const part of ['Always use pnpm', 'Codex: Build part 59. Part 59 works.', 'Gemini: What is a palindrome?. A palindrome reads the same both ways.']) expect(block).toContain(part)
    expect(block).not.toContain('Build part 5.')
    expect(block.length).toBeLessThan(3000)
    expect(memoryText().length).toBeGreaterThan(50_000)
    expect(h.store.conversationEvents(c.id).find((e) => e.kind === 'memory')?.title).toMatch(/summary of earlier work with OpenAI, about \d+ tokens/)
  })

  it('gives a model part of a long memory file and points it to the search', async () => {
    await serve([{ tool: 'read_file', input: { path: '.linkit/MEMORY.md' } }, { tool: 'search_text', input: { query: 'note 70', folder: '.linkit' } }, { text: 'Done.' }])
    h.memory.edit(h.projectId, (all) => { for (let i = 0; i < 90; i++) all.push(newMemory(h.projectId, { category: 'stack', title: `Note ${i}`, content: `Text of note ${i}` }, 'import')) })
    await h.manager.send(h.conversation('gemini-api', 'manual').id, 'Read it all', [])
    expect(sent()).toMatch(/\d+ more lines\. Use search_text with the folder \.linkit/)
    expect(sent()).toMatch(/MEMORY\.md:\d+: Text of note 70/)
  })

  it('tells an agent where the files are once, and leaves greetings alone', async () => {
    await serve([{ text: 'Hello.' }, { text: 'One.' }, { text: 'Two.' }])
    h.memory.create(h.projectId, { category: 'stack', title: 'Colour', content: 'Teal everywhere' }, 'user')
    const c = h.conversation('gemini-api', 'manual')
    await h.manager.send(c.id, 'hi', [])
    expect(sent()).not.toContain('project-memory')
    await h.manager.send(c.id, 'Why is it slow?', [])
    await h.manager.send(c.id, 'And why again?', [])
    expect(sent().split('<project-memory>')).toHaveLength(2)
    expect(sent()).toContain('- Colour')
  })

  it('keeps blocked agents and private notes apart', async () => {
    await serve([{ text: 'One.' }])
    const m = h.memory.create(h.projectId, { category: 'stack', title: 'Database', content: 'We use PostgreSQL' }, 'user')
    h.memory.update(h.projectId, m.id, { shared: false })
    expect(memoryText()).not.toContain('PostgreSQL')
    expect(h.memory.list(h.projectId)).toMatchObject([{ id: m.id, shared: false }])
    expect(h.memory.relevant(h.projectId, 'postgresql')).toEqual([])
    h.memory.update(h.projectId, m.id, { shared: true })
    expect(memoryText()).toContain('PostgreSQL')
    h.store.setSettings({ memoryBlockedAgents: ['gemini-api'] })
    await h.manager.send(h.conversation('gemini-api', 'manual').id, 'Is it postgresql?', [])
    expect(sent()).not.toContain('project-memory')
  })

  it('reads what a person or an agent writes in the file', () => {
    h.manager.adoptProject(h.projectId)
    const kept = h.memory.create(h.projectId, { category: 'decision', title: 'Port', content: 'The server listens on 4000' }, 'user')
    appendFileSync(file('MEMORY.md'), '\n## Coding conventions\n\n### Tabs\nIndent with tabs\n\n## House rules\nNever commit on Fridays\n')
    expect(h.memory.relevant(h.projectId, 'which port does the server use?').map((m) => m.id)).toEqual([kept.id])
    expect(h.memory.list(h.projectId, 'fridays')).toMatchObject([{ title: 'House rules', category: 'conventions' }])
    h.memory.create(h.projectId, { category: 'stack', title: 'New', content: 'Another note' }, 'user')
    for (const part of ['Indent with tabs', 'Never commit on Fridays', 'Another note', '4000']) expect(memoryText()).toContain(part)
    expect(h.memory.list(h.projectId, '"; DROP TABLE memories; --')).toEqual([])
    h.memory.update(h.projectId, kept.id, { archived: true })
    expect(memoryText()).not.toContain('4000')
    expect(readFileSync(file('ARCHIVE.md'), 'utf8')).toContain('4000')
    h.memory.remove(h.projectId, kept.id)
    expect(readFileSync(file('ARCHIVE.md'), 'utf8')).not.toContain('4000')
  })

  it('brings back exactly what was written, whatever a note contains', () => {
    const notes = ['## Heading\n### Smaller\n# Big\n\\## Escaped', '```sh\n# comment\n## two\n```', '<!-- id: fake; by: import -->\ntext', 'one\n\n\ntwo', '- [x] done; pinned: yes'].map((content, i) => ({ ...newMemory('p', { category: 'solution', title: `Note ${i}; <!-- x -->`, content }, 'import', 'claude', 'c-1'), createdAt: 1000 * (9 - i), updatedAt: 5000, pinned: i === 1 }))
    const text = renderMemories(notes, 'Mine')
    expect(parseMemories(text, 'p', 0)).toEqual({ preamble: 'Mine', memories: notes })
    expect(renderMemories(parseMemories(text.replaceAll('\n', '\r\n'), 'p', 0).memories, 'Mine')).toBe(text)
  })

  it('moves memories from the database into the files once, and keeps private ones out of the project', () => {
    const add = h.store.db.run.bind(h.store.db)
    const row = (id: string, title: string, shared: number, archived: number): number => add('INSERT INTO memories(id, project_id, category, title, content, source, shared, archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1000, 2000)', id, h.projectId, 'stack', title, `About ${title}`, 'user', shared, archived)
    row('a', 'Alpha', 1, 0)
    row('b', 'Beta', 0, 0)
    row('c', 'Gamma', 1, 1)
    const conversation = h.store.createConversation(h.projectId, 'claude', 'manual')
    h.store.saveMessage({ id: 'm', conversationId: conversation.id, turnId: 't', role: 'user', agentId: 'claude', content: 'An older question', status: 'complete', createdAt: 1, attachments: [] })
    h.manager.adoptProject(h.projectId)
    expect(h.memory.list(h.projectId, '', true).map((m) => m.id).toSorted()).toEqual(['a', 'b', 'c'])
    expect(memoryText()).toContain('About Alpha')
    expect(memoryText()).not.toContain('Beta')
    expect(readFileSync(file('ARCHIVE.md'), 'utf8')).toContain('About Gamma')
    expect(h.store.databaseMemories(h.projectId)).toEqual([])
    expect(history()).toEqual([expect.stringContaining('An older question')])
    h.memory.forgetConversation(h.projectId, conversation.id)
    expect(history()).toEqual([])
  })

  it('keeps the memory of a project that was used under the app\'s earlier name', () => {
    const old = join(h.project, '.neurodesk')
    mkdirSync(join(old, 'history'), { recursive: true })
    writeFileSync(join(old, 'MEMORY.md'), '# Project memory\n\nKept by NeuroDesk AI and shared with every agent.\n\n## Decisions\n\n### Use pnpm\nAlways.\n')
    writeFileSync(join(old, 'history/a.md'), 'earlier talk')
    const memory = new ProjectMemory(h.store, join(h.dir, 'private'))
    expect(memory.list(h.projectId).map((m) => m.title)).toEqual(['Use pnpm'])
    memory.close()
    expect(existsSync(old)).toBe(false)
    expect(memoryText()).toContain('Kept by Linkit AI and')
    expect(history()).toEqual(['earlier talk'])
  })

  it('does not follow a link out of the project, and a message still goes through', async () => {
    const outside = join(h.dir, 'outside')
    mkdirSync(outside)
    symlinkSync(outside, join(h.project, '.linkit'))
    await serve([{ text: 'Fine.' }])
    const c = h.conversation('gemini-api', 'manual')
    await h.manager.send(c.id, 'Why is it slow?', [])
    expect(h.store.messages(c.id).at(-1)).toMatchObject({ status: 'complete', content: 'Fine.' })
    expect(readdirSync(outside)).toEqual([])
    expect(h.events.filter((e) => e.event === 'notice')).toHaveLength(1)
  })

  it('lets a model search past conversations only when it asks for that folder', async () => {
    h.manager.adoptProject(h.projectId)
    writeFileSync(file('history/old-12345678.md'), 'the zebra decision\n')
    await serve([{ tool: 'search_text', input: { query: 'zebra' } }, { tool: 'search_text', input: { query: 'zebra', folder: '.linkit/history' } }, { text: 'Found.' }])
    await h.manager.send(h.conversation('gemini-api', 'manual').id, 'What about the animal?', [])
    expect(JSON.stringify(server!.requests[1])).toContain('Nothing matches.')
    expect(sent()).toContain('.linkit/history/old-12345678.md:1: the zebra decision')
  })

  it('clears memories and conversations when asked, and nothing else', () => {
    h.manager.adoptProject(h.projectId)
    h.memory.create(h.projectId, { category: 'stack', title: 'A', content: 'b' }, 'user')
    expect(h.memory.count()).toBe(1)
    h.memory.clearHistory()
    expect(existsSync(file('history'))).toBe(false)
    expect(h.memory.count()).toBe(1)
    h.memory.clearMemories()
    expect(h.memory.count()).toBe(0)
    expect(existsSync(join(h.project, 'README.md'))).toBe(true)
    rmSync(h.project, { recursive: true })
    expect(h.memory.count()).toBe(0)
  })

  it('keeps what is meant to last, and nothing else, from what a person says', () => {
    for (const text of ['Always use pnpm here.', 'Please remember that the API is v2', 'We decided to drop Redis.', 'From now on, write tests first']) expect(statedMemory(text)?.content, text).toBe(text)
    for (const text of ['Fix the bug where it never loads', 'We use Redis, right?', 'Why always me here?', 'remember']) expect(statedMemory(text), text).toBeNull()
    expect(statedMemory('Add a button. Never use inline styles.')?.content).toBe('Never use inline styles.')
  })

  it('cuts its own notes to the outcome, and keeps what a person wrote', () => {
    const note = turnMemory('Fix the cart', `Discounts are applied in order.\n${'x'.repeat(900)}`, Array.from({ length: 9 }, (_, i) => ({ path: `src/${i}.ts`, kind: 'modified' as const })), [])!
    const short = condense({ ...note, source: 'automatic' })
    expect(short).toMatch(/^Discounts are applied in order\. x+… Files: src\/0\.ts, src\/1\.ts, src\/2\.ts, src\/3\.ts and 5 more$/)
    expect(condense({ title: 'a', content: 'Files: keep this', source: 'user' })).toBe('Files: keep this')
    expect(condense({ title: 'a', content: 'Rewritten by hand', source: 'automatic' })).toBe('Rewritten by hand')
    expect(memoryGuide([])).not.toContain('- ')
  })
})
