import { createHash, randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  EARLIER_MEMORY_FOLDER, MEMORY_CATEGORIES, MEMORY_FILE, MEMORY_FOLDER, MEMORY_LABELS, type ActivityEvent, type Conversation, type FileChange, type Memory, type MemoryCategory, type MemoryInput, type MemoryPatch, type Message
} from '@shared/types'
import { Database, type Row } from '../db/database'
import { ftsQuery, type Store } from '../db/store'
import { resolveInside } from './files'
import { log } from './logger'
import { redact } from './redact'

const HISTORY = `${MEMORY_FOLDER}/history`
const ARCHIVE = `${MEMORY_FOLDER}/ARCHIVE.md`
const HEADER = `# Project memory

Kept by Linkit AI and shared with every agent used on this project. You can edit this file: write a note as a third-level heading with text below it, under any of the headings here. Keep passwords and keys out of it.

Earlier conversations are in the \`history\` folder beside this file, and notes that no longer apply are in \`ARCHIVE.md\`. Agents get what they need from here by themselves, so search these files for a word instead of reading them whole. Git ignores this folder. To share it through Git, delete the \`.gitignore\` file in it.
`
const ARCHIVE_HEADER = `# Archived memory

Notes that were archived or marked as outdated. They are not given to agents.
`
const PRIVATE_HEADER = `# Private memory

Notes that are not shared with agents. This file is kept outside the project for that reason.
`

/** The project's notes, the ones that no longer apply, and the ones agents must not see, which stay out of the project. */
type Place = 'current' | 'archive' | 'private'
const PLACES: Place[] = ['current', 'archive', 'private']
const placeOf = (m: Memory): Place => (!m.shared ? 'private' : m.archived || m.outdated ? 'archive' : 'current')
const HEADERS: Record<Place, string> = { current: HEADER, archive: ARCHIVE_HEADER, private: PRIVATE_HEADER }

/** A copy of the files for searching. It lives only while the app runs, and is filled again whenever a file changes. */
const INDEX = `
  CREATE TABLE memories (project_id TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL, usable INTEGER NOT NULL, data TEXT NOT NULL);
  CREATE VIRTUAL TABLE memories_fts USING fts5(title, content, content='memories', content_rowid='rowid', tokenize='porter unicode61');
  CREATE TRIGGER memories_ai AFTER INSERT ON memories BEGIN INSERT INTO memories_fts(rowid, title, content) VALUES (new.rowid, new.title, new.content); END;
  CREATE TRIGGER memories_ad AFTER DELETE ON memories BEGIN INSERT INTO memories_fts(memories_fts, rowid, title, content) VALUES ('delete', old.rowid, old.title, old.content); END;
`

const hash = (text: string): string => createHash('sha256').update(text).digest('hex')
const line = (text: string): string => text.replace(/\s+/g, ' ').trim()

export function newMemory(projectId: string, input: MemoryInput, source: Memory['source'], agentId: string | null = null, conversationId: string | null = null): Memory {
  const now = Date.now()
  return {
    id: randomUUID(), projectId, category: input.category, title: line(redact(input.title)), content: redact(input.content).trim(), source, agentId, conversationId,
    pinned: false, archived: false, outdated: false, shared: true, createdAt: now, updatedAt: now
  }
}

/** Headings inside a note get a backslash, so that they are not taken for the start of another note. */
const escape = (text: string): string => text.replace(/^(\\*#{2,3} )/gm, '\\$1')
const unescape = (text: string): string => text.replace(/^\\(\\*#{2,3} )/gm, '$1')

export function renderMemories(memories: Memory[], preamble: string): string {
  const parts = [preamble.trim()]
  for (const category of MEMORY_CATEGORIES) {
    const own = memories.filter((m) => m.category === category).toSorted((a, b) => b.createdAt - a.createdAt)
    if (own.length === 0) continue
    parts.push(`## ${MEMORY_LABELS[category]}`)
    for (const m of own) {
      const about = [
        `id: ${m.id}`, `by: ${m.source}`, m.agentId && `agent: ${m.agentId}`, m.conversationId && `conversation: ${m.conversationId}`, `created: ${new Date(m.createdAt).toISOString()}`,
        `updated: ${new Date(m.updatedAt).toISOString()}`, m.pinned && 'pinned', m.archived && 'archived', m.outdated && 'outdated'
      ].filter(Boolean).join('; ')
      parts.push(`### ${line(m.title)}\n<!-- ${about} -->\n${escape(m.content)}`)
    }
  }
  return `${parts.join('\n\n')}\n`
}

/** Reads a memory file, including notes a person or an agent wrote by hand without any details. */
export function parseMemories(text: string, projectId: string, modified: number, shared = true): { preamble: string; memories: Memory[] } {
  const memories: Memory[] = []
  const preamble: string[] = []
  const seen = new Set<string>()
  let category: MemoryCategory | null = null
  let heading = ''
  let title: string | null = null
  let body: string[] = []
  const close = (): void => {
    const about = title === null ? undefined : /^<!-- (.*) -->$/.exec(body[0] ?? '')?.[1]
    const content = unescape((about === undefined ? body : body.slice(1)).join('\n').trim())
    body = []
    if (title === null && !content) return
    const fields = new Map((about ?? '').split(';').map((f) => [f.split(':')[0]!.trim(), f.slice(f.indexOf(':') + 1).trim()]))
    const name = title || heading || line(content).slice(0, 90)
    let id = /^[\w-]{1,64}$/.test(fields.get('id') ?? '') ? fields.get('id')! : hash(`${category}\n${name}\n${content}`).slice(0, 32)
    if (seen.has(id)) id = hash(`${id}\n${memories.length}`).slice(0, 32)
    seen.add(id)
    const source = (['user', 'automatic', 'import'] as const).find((s) => s === fields.get('by')) ?? 'user'
    memories.push({
      id, projectId, category: category ?? 'conventions', title: name, content, source, agentId: fields.get('agent') ?? null, conversationId: fields.get('conversation') ?? null,
      pinned: fields.has('pinned'), archived: fields.has('archived'), outdated: fields.has('outdated'), shared,
      createdAt: Date.parse(fields.get('created') ?? '') || modified, updatedAt: Date.parse(fields.get('updated') ?? '') || modified
    })
  }
  let started = false
  for (const row of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const found = /^(#{2,3}) (.*)$/.exec(row)
    if (!found) {
      ;(started ? body : preamble).push(row)
      continue
    }
    if (started) close()
    started = true
    if (found[1] === '###') title = found[2]!.trim()
    else {
      const label = found[2]!.trim()
      category = MEMORY_CATEGORIES.find((c) => MEMORY_LABELS[c].toLowerCase() === label.toLowerCase()) ?? null
      heading = category ? '' : label
      title = null
    }
  }
  if (started) close()
  return { preamble: preamble.join('\n').trim(), memories }
}

export interface RecordedTurn {
  at: number
  agent: string
  ask: Message | undefined
  answer: Message | undefined
  events: ActivityEvent[]
  changes: Pick<FileChange, 'path' | 'kind'>[]
}
const two = (n: number): string => String(n).padStart(2, '0')
const day = (at: number): string => {
  const d = new Date(at)
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}
const clock = (at: number): string => `${two(new Date(at).getHours())}:${two(new Date(at).getMinutes())}`

export function renderTurn({ at, agent, ask, answer, events, changes }: RecordedTurn): string {
  const steps = events.filter((e) => !['prompt', 'memory', 'approval', 'turn'].includes(e.kind)).map((e) => {
    const files = e.detail.files?.length ? `: ${e.detail.files.join(', ')}` : ''
    return `- ${line(e.kind === 'command' ? `Ran ${e.detail.command ?? e.title}` : `${e.title}${files}`)}${e.status === 'failed' ? ' (failed)' : ''}${e.kind === 'error' && e.detail.output ? `: ${line(e.detail.output).slice(0, 500)}` : ''}`
  })
  const ended = answer?.status === 'cancelled' ? 'Stopped before it finished.' : answer?.status === 'error' ? 'Ended with an error.' : ''
  return redact([
    `## ${day(at)} ${clock(at)}, ${agent}${answer?.model ? ` (${answer.model})` : ''}`,
    ask && `**You**\n\n${escape(ask.content.trim())}`,
    ask?.attachments.length ? `Attached: ${ask.attachments.map((a) => a.name).join(', ')}` : '',
    steps.length ? `**Steps**\n\n${steps.join('\n')}` : '',
    changes.length ? `**Files changed**\n\n${changes.map((c) => `- ${c.path} (${c.kind})`).join('\n')}` : '',
    answer?.content.trim() ? `**${agent}**\n\n${escape(answer.content.trim())}` : '',
    ended
  ].filter(Boolean).join('\n\n'))
}

interface Loaded {
  /** The time and size of each file when it was read. */
  stamp: string
  preambles: Record<Place, string>
  memories: Memory[]
}

/**
 * Shared memory, kept as text files in the project itself so that any agent can read them. The files are the only
 * copy: they are read again whenever they change, so a person or an agent can edit them directly.
 */
export class ProjectMemory {
  private readonly index = new Database(':memory:', [INDEX])
  private readonly loaded = new Map<string, Loaded>()

  constructor(private readonly store: Store, private readonly privateDir: string) {}

  private root(projectId: string): string {
    const project = this.store.projects().find((p) => p.id === projectId)
    if (!project) throw new Error('Project not found')
    if (!existsSync(project.path)) throw new Error('The project folder is missing')
    this.rename(project.path)
    return project.path
  }
  /** Projects used before the app was called Linkit keep their notes and history, under the folder's new name. */
  private rename(root: string): void {
    const before = join(root, EARLIER_MEMORY_FOLDER)
    const after = join(root, MEMORY_FOLDER)
    if (existsSync(after) || !lstatSync(before, { throwIfNoEntry: false })?.isDirectory()) return
    renameSync(before, after)
    log.info('memory', `Renamed ${EARLIER_MEMORY_FOLDER} to ${MEMORY_FOLDER}`)
    const file = join(after, 'MEMORY.md')
    if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) return
    const text = readFileSync(file, 'utf8')
    const updated = text.replace('Kept by NeuroDesk AI and', 'Kept by Linkit AI and')
    if (updated !== text) this.put(file, updated)
  }
  private file(projectId: string, root: string, place: Place): string {
    if (place !== 'private') return resolveInside(root, place === 'current' ? MEMORY_FILE : ARCHIVE)
    if (!/^[\w-]+$/.test(projectId)) throw new Error('Invalid project')
    return join(this.privateDir, `${projectId}.md`)
  }
  /** Git ignores the folder from the start, because what is said to an agent should not be published by accident. */
  private prepare(root: string): void {
    const folder = resolveInside(root, MEMORY_FOLDER)
    if (existsSync(folder)) return
    mkdirSync(folder)
    writeFileSync(join(folder, '.gitignore'), '# Keeps shared memory and past conversations out of Git. Delete this file to include them.\n*\n')
  }
  private put(target: string, text: string): void {
    mkdirSync(dirname(target), { recursive: true })
    const temp = `${target}.${process.pid}.tmp`
    writeFileSync(temp, text)
    renameSync(temp, target)
  }
  private write(projectId: string, root: string, memories: Memory[], preambles: Record<Place, string>): void {
    this.prepare(root)
    // Where a note is going is written before where it was, so a failure in between cannot lose it.
    const texts = PLACES.map((place) => {
      const own = memories.filter((m) => placeOf(m) === place)
      const target = this.file(projectId, root, place)
      return { target, count: own.length, there: existsSync(target), text: renderMemories(own, preambles[place] || HEADERS[place]) }
    }).filter((t) => (t.there ? readFileSync(t.target, 'utf8') !== t.text : t.count > 0))
    const before = new Map(texts.map((t) => [t.target, t.there ? statSync(t.target).size : 0]))
    for (const t of texts.toSorted((a, b) => b.text.length - before.get(b.target)! - (a.text.length - before.get(a.target)!))) this.put(t.target, t.text)
  }

  private load(projectId: string): Loaded {
    const root = this.root(projectId)
    this.moveFromDatabase(projectId, root)
    const files = PLACES.map((place) => ({ place, target: this.file(projectId, root, place) })).map((f) => ({ ...f, info: statSync(f.target, { throwIfNoEntry: false }) }))
    const stamp = files.map((f) => (f.info ? `${f.info.mtimeMs}:${f.info.size}:${f.info.ino}` : '-')).join('|')
    const known = this.loaded.get(projectId)
    if (known?.stamp === stamp) return known
    const next: Loaded = { stamp, preambles: { current: '', archive: '', private: '' }, memories: [] }
    const ids = new Set<string>()
    for (const { place, target, info } of files) {
      if (!info?.isFile()) continue
      const { preamble, memories } = parseMemories(readFileSync(target, 'utf8'), projectId, info.mtimeMs, place !== 'private')
      next.preambles[place] = preamble
      // The same note in two files is the trace of a move that was cut short.
      for (const m of memories) {
        if (ids.has(m.id)) continue
        ids.add(m.id)
        next.memories.push(place === 'archive' && !m.archived && !m.outdated ? { ...m, archived: true } : m)
      }
    }
    this.index.transaction(() => {
      this.index.run('DELETE FROM memories WHERE project_id = ?', projectId)
      for (const m of next.memories) this.index.run('INSERT INTO memories VALUES (?, ?, ?, ?, ?)', projectId, m.title, m.content, Number(placeOf(m) === 'current'), JSON.stringify(m))
    })
    this.loaded.set(projectId, next)
    return next
  }
  /** Versions before this one kept memories in the app's database. Each project's are moved the first time they are needed. */
  private moveFromDatabase(projectId: string, root: string): void {
    const old = this.store.databaseMemories(projectId)
    if (old.length === 0) return
    const read = (place: Place): ReturnType<typeof parseMemories> => {
      const target = this.file(projectId, root, place)
      return existsSync(target) ? parseMemories(readFileSync(target, 'utf8'), projectId, statSync(target).mtimeMs, place !== 'private') : { preamble: '', memories: [] }
    }
    const now = { current: read('current'), archive: read('archive'), private: read('private') }
    const there = PLACES.flatMap((p) => now[p].memories)
    const ids = new Set(there.map((m) => m.id))
    const added = old.filter((m) => !ids.has(m.id)).map((m) => ({ ...m, title: redact(m.title), content: redact(m.content) }))
    this.write(projectId, root, [...there, ...added], { current: now.current.preamble, archive: now.archive.preamble, private: now.private.preamble })
    const written = new Set(PLACES.flatMap((p) => read(p).memories.map((m) => m.id)))
    if (!old.every((m) => written.has(m.id))) throw new Error('The memories could not be moved into the project folder')
    this.store.dropDatabaseMemories(projectId)
    log.info('memory', `Moved ${old.length} memories from the database to ${MEMORY_FILE}`)
  }
  private search(projectId: string, match: string, usableOnly: boolean, limit: number): Memory[] {
    return this.index.all(
      `SELECT m.data FROM memories_fts JOIN memories m ON m.rowid = memories_fts.rowid WHERE memories_fts MATCH ? AND m.project_id = ? ${usableOnly ? 'AND m.usable = 1' : ''} ORDER BY bm25(memories_fts) LIMIT ?`,
      match, projectId, limit
    ).map((r: Row) => JSON.parse(r.data as string) as Memory)
  }

  list(projectId: string, query = '', includeArchived = false): Memory[] {
    const { memories } = this.load(projectId)
    const match = ftsQuery(query, 'all')
    const found = match ? this.search(projectId, match, false, 100_000) : memories.toSorted((a, b) => b.updatedAt - a.updatedAt)
    return found.filter((m) => includeArchived || !m.archived).toSorted((a, b) => Number(b.pinned) - Number(a.pinned))
  }
  /** What agents may be given, newest first. */
  shareable(projectId: string): Memory[] {
    return this.list(projectId).filter((m) => placeOf(m) === 'current')
  }
  /** Memories for a prompt: pinned first, then by relevance. */
  relevant(projectId: string, prompt: string, limit = 12): Memory[] {
    const pinned = this.shareable(projectId).filter((m) => m.pinned)
    const match = ftsQuery(prompt, 'any')
    return [...pinned, ...(match ? this.search(projectId, match, true, limit + pinned.length).filter((m) => !m.pinned).slice(0, limit) : [])]
  }

  /** Reads the files, lets the caller change the notes, and writes back what is different. */
  edit<T>(projectId: string, change: (memories: Memory[]) => T): T {
    const { memories, preambles } = this.load(projectId)
    const next = structuredClone(memories)
    const result = change(next)
    this.write(projectId, this.root(projectId), next, preambles)
    this.loaded.delete(projectId)
    return result
  }
  create(projectId: string, input: MemoryInput, source: Memory['source'], agentId: string | null = null, conversationId: string | null = null): Memory {
    const memory = newMemory(projectId, input, source, agentId, conversationId)
    this.edit(projectId, (all) => all.push(memory))
    return memory
  }
  update(projectId: string, id: string, patch: MemoryPatch): Memory {
    return this.edit(projectId, (all) => {
      const memory = all.find((m) => m.id === id)
      if (!memory) throw new Error('Memory not found. The file may have changed.')
      return Object.assign(memory, patch, {
        ...(patch.title ? { title: line(redact(patch.title)) } : {}), ...(patch.content ? { content: redact(patch.content).trim() } : {}), updatedAt: Date.now()
      })
    })
  }
  remove(projectId: string, id: string): void {
    this.edit(projectId, (all) => {
      const at = all.findIndex((m) => m.id === id)
      if (at >= 0) all.splice(at, 1)
    })
  }

  // Past conversations ---------------------------------------------------
  private historyFile(root: string, conversationId: string): string | null {
    const folder = resolveInside(root, HISTORY)
    const name = existsSync(folder) ? readdirSync(folder).find((f) => f.endsWith(`-${conversationId.slice(0, 8)}.md`)) : undefined
    return name ? resolveInside(root, `${HISTORY}/${name}`) : null
  }
  /** Whether there are conversations on file, apart from one. */
  hasHistory(projectId: string, except = ''): boolean {
    const folder = resolveInside(this.root(projectId), HISTORY)
    return existsSync(folder) && readdirSync(folder).some((f) => f.endsWith('.md') && !(except && f.endsWith(`-${except.slice(0, 8)}.md`)))
  }
  /** Adds one exchange to the conversation's own file. */
  record(conversation: Conversation, turn: RecordedTurn): void {
    const root = this.root(conversation.projectId)
    this.prepare(root)
    let target = this.historyFile(root, conversation.id)
    if (!target) {
      const slug = redact(conversation.title).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '')
      target = resolveInside(root, `${HISTORY}/${[day(conversation.createdAt), slug, conversation.id.slice(0, 8)].filter(Boolean).join('-')}.md`)
      mkdirSync(dirname(target), { recursive: true })
      appendFileSync(target, `# ${line(redact(conversation.title))}\n`)
    }
    appendFileSync(target, `\n${renderTurn(turn)}\n`)
  }
  forgetConversation(projectId: string, conversationId: string): void {
    const project = this.store.projects().find((p) => p.id === projectId)
    const target = project && existsSync(project.path) ? this.historyFile(project.path, conversationId) : null
    if (target) rmSync(target)
  }

  /** Sets a project up without being asked: the memory file, and a record of the conversations it already has. */
  adopt(projectId: string, agentName: (id: string) => string): void {
    const root = this.root(projectId)
    this.load(projectId)
    const target = this.file(projectId, root, 'current')
    this.prepare(root)
    if (!existsSync(target)) this.put(target, HEADER)
    const history = resolveInside(root, HISTORY)
    if (existsSync(history)) return
    mkdirSync(history)
    for (const c of this.store.conversations(projectId)) {
      const messages = this.store.messages(c.id, null, 100_000).filter((m) => m.role !== 'handover')
      const events = Map.groupBy(this.store.conversationEvents(c.id, 100_000), (e) => e.turnId)
      const changes = Map.groupBy(this.store.changes(c.id), (f) => f.turnId)
      for (const [turnId, both] of Map.groupBy(messages, (m) => m.turnId)) {
        const answer = both.find((m) => m.role === 'assistant')
        this.record(c, { at: both[0]!.createdAt, agent: agentName(answer?.agentId ?? c.agentId), ask: both.find((m) => m.role === 'user'), answer, events: events.get(turnId) ?? [], changes: turnId ? changes.get(turnId) ?? [] : [] })
      }
    }
  }

  /** The files in the project stay with the project. Only what was kept apart from it goes. */
  forgetProject(projectId: string): void {
    rmSync(join(this.privateDir, `${projectId}.md`), { force: true })
    this.loaded.delete(projectId)
  }

  // Privacy --------------------------------------------------------------
  private present(): { id: string; path: string }[] {
    return this.store.projects().filter((p) => existsSync(p.path))
  }
  count(): number {
    return this.present().reduce((sum, p) => {
      try {
        return sum + this.load(p.id).memories.length
      } catch (error) {
        log.error('memory', error)
        return sum
      }
    }, 0)
  }
  clearMemories(): void {
    for (const p of this.present()) for (const place of PLACES) rmSync(this.file(p.id, p.path, place), { force: true })
    rmSync(this.privateDir, { recursive: true, force: true })
    this.loaded.clear()
  }
  clearHistory(): void {
    for (const p of this.present()) rmSync(resolveInside(p.path, HISTORY), { recursive: true, force: true })
  }
  /** `ask` settles when the folder may be read, which can take until the person has answered the system's question. */
  async purgeHistory(days: number, ask: (path: string) => Promise<void>): Promise<void> {
    const cutoff = Date.now() - days * 86_400_000
    for (const p of this.present()) {
      try {
        await ask(p.path)
        const folder = resolveInside(p.path, HISTORY)
        if (!existsSync(folder)) continue
        for (const name of readdirSync(folder)) if (name.endsWith('.md') && statSync(join(folder, name)).mtimeMs < cutoff) rmSync(join(folder, name))
      } catch (error) {
        log.error('memory', error)
      }
    }
  }
  close(): void {
    this.index.close()
  }
}
