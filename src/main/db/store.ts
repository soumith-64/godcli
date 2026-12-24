import { randomUUID } from 'node:crypto'
import type { SQLInputValue } from 'node:sqlite'
import {
  DEFAULT_SETTINGS, type ActivityEvent, type Attachment, type Conversation, type FileChange, type Memory,
  type MemoryInput, type MemoryPatch, type Message, type Settings, type Task, type TimelineQuery, type Usage
} from '@shared/types'
import type { Database, Row } from './database'

const bool = (value: unknown): boolean => value === 1

const toConversation = (r: Row): Conversation => ({
  id: r.id as string,
  projectId: r.project_id as string,
  title: r.title as string,
  agentId: r.agent_id as string,
  model: r.model as string | null,
  effort: r.effort as string | null,
  permission: r.permission as Conversation['permission'],
  draft: r.draft as string,
  role: r.role as string | null,
  workspace: r.workspace as string | null,
  groupId: r.group_id as string | null,
  createdAt: r.created_at as number,
  updatedAt: r.updated_at as number
})
const toMessage = (r: Row, attachments: Attachment[]): Message => ({
  id: r.id as string,
  conversationId: r.conversation_id as string,
  turnId: r.turn_id as string | null,
  role: r.role as Message['role'],
  agentId: r.agent_id as string | null,
  content: r.content as string,
  status: r.status as Message['status'],
  createdAt: r.created_at as number,
  attachments,
  model: r.model as string | null,
  firstWordMs: r.first_word_ms as number | null
})
const toEvent = (r: Row): ActivityEvent => ({
  id: r.id as string,
  projectId: r.project_id as string,
  conversationId: r.conversation_id as string | null,
  turnId: r.turn_id as string | null,
  agentId: r.agent_id as string | null,
  kind: r.kind as ActivityEvent['kind'],
  title: r.title as string,
  status: r.status as ActivityEvent['status'],
  startedAt: r.started_at as number,
  endedAt: r.ended_at as number | null,
  detail: JSON.parse(r.detail as string) as ActivityEvent['detail']
})
const toMemory = (r: Row): Memory => ({
  id: r.id as string,
  projectId: r.project_id as string,
  category: r.category as Memory['category'],
  title: r.title as string,
  content: r.content as string,
  source: r.source as Memory['source'],
  agentId: r.agent_id as string | null,
  conversationId: r.conversation_id as string | null,
  pinned: bool(r.pinned),
  archived: bool(r.archived),
  outdated: bool(r.outdated),
  shared: bool(r.shared),
  createdAt: r.created_at as number,
  updatedAt: r.updated_at as number
})
const toTask = (r: Row): Task => ({
  id: r.id as string,
  projectId: r.project_id as string,
  title: r.title as string,
  description: r.description as string,
  status: r.status as Task['status'],
  priority: r.priority as Task['priority'],
  agentId: r.agent_id as string | null,
  conversationId: r.conversation_id as string | null,
  createdAt: r.created_at as number,
  completedAt: r.completed_at as number | null
})
const toChange = (r: Row): FileChange => ({
  id: r.id as string,
  projectId: r.project_id as string,
  conversationId: r.conversation_id as string,
  turnId: r.turn_id as string,
  agentId: r.agent_id as string,
  path: r.path as string,
  kind: r.kind as FileChange['kind'],
  additions: r.additions as number,
  deletions: r.deletions as number,
  reverted: bool(r.reverted),
  inCopy: r.root !== null,
  createdAt: r.created_at as number
})

/** Turns free text into a safe FTS5 query: quoted terms joined by OR (recall) or AND with prefixes (search box). */
export function ftsQuery(text: string, mode: 'any' | 'all'): string | null {
  const terms = [...new Set(text.toLowerCase().match(/[\p{L}\p{N}_]{2,}/gu) ?? [])].filter((t) => mode === 'all' || !STOP.has(t))
  if (terms.length === 0) return null
  return terms.slice(0, 40).map((t) => (mode === 'all' ? `"${t}"*` : `"${t}"`)).join(mode === 'all' ? ' AND ' : ' OR ')
}
const STOP = new Set('the and for with that this from into have has are was were you your can please make add use not but all any its it is in on of to an as be by or if we me my do so at'.split(' '))

export interface CheckpointRow {
  turnId: string
  projectId: string
  beforeTree: string
  afterTree: string | null
  /** Null means the project folder. */
  root: string | null
}

export class Store {
  constructor(readonly db: Database) {}

  // Settings -------------------------------------------------------------
  settings(): Settings {
    const stored: Record<string, unknown> = {}
    for (const row of this.db.all('SELECT key, value FROM settings')) {
      if (Object.hasOwn(DEFAULT_SETTINGS, row.key as string)) stored[row.key as string] = JSON.parse(row.value as string)
    }
    return { ...structuredClone(DEFAULT_SETTINGS), ...stored, layout: { ...DEFAULT_SETTINGS.layout, ...(stored.layout as object | undefined) } }
  }
  setSettings(patch: Partial<Settings>): Settings {
    this.db.transaction(() => {
      for (const [key, value] of Object.entries(patch)) {
        this.db.run('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value))
      }
    })
    return this.settings()
  }
  resetSettings(): Settings {
    this.db.run("DELETE FROM settings WHERE key NOT IN ('onboarded', 'customAgents', 'customProviders', 'roles', 'mcpServers', 'permissionRules', 'bookmarks')")
    return this.settings()
  }

  // Projects -------------------------------------------------------------
  projects(): Omit<import('@shared/types').Project, 'exists'>[] {
    return this.db.all('SELECT * FROM projects ORDER BY last_opened_at DESC').map((r) => ({
      id: r.id as string, name: r.name as string, path: r.path as string,
      createdAt: r.created_at as number, lastOpenedAt: r.last_opened_at as number
    }))
  }
  upsertProject(name: string, path: string): string {
    const now = Date.now()
    const existing = this.db.get('SELECT id FROM projects WHERE path = ?', path)
    if (existing) {
      this.touchProject(existing.id as string)
      return existing.id as string
    }
    const id = randomUUID()
    this.db.run('INSERT INTO projects VALUES (?, ?, ?, ?, ?)', id, name, path, now, now)
    return id
  }
  touchProject(id: string): void {
    this.db.run('UPDATE projects SET last_opened_at = ? WHERE id = ?', Date.now(), id)
  }
  removeProject(id: string): void {
    this.db.run('DELETE FROM projects WHERE id = ?', id)
  }

  // Conversations --------------------------------------------------------
  conversations(projectId: string): Conversation[] {
    return this.db.all('SELECT * FROM conversations WHERE project_id = ? ORDER BY updated_at DESC', projectId).map(toConversation)
  }
  conversationIds(): string[] {
    return this.db.all('SELECT id FROM conversations').map((r) => r.id as string)
  }
  conversation(id: string): Conversation {
    const row = this.db.get('SELECT * FROM conversations WHERE id = ?', id)
    if (!row) throw new Error('Conversation not found')
    return toConversation(row)
  }
  createConversation(projectId: string, agentId: string, permission: Conversation['permission']): Conversation {
    const id = randomUUID()
    const now = Date.now()
    this.db.run(
      'INSERT INTO conversations(id, project_id, title, agent_id, permission, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id, projectId, 'New conversation', agentId, permission, now, now
    )
    return this.conversation(id)
  }
  updateConversation(id: string, patch: Partial<Pick<Conversation, 'title' | 'model' | 'effort' | 'permission' | 'draft' | 'agentId' | 'role'>>, touch = false): Conversation {
    const columns: Record<string, string> = { title: 'title', model: 'model', effort: 'effort', permission: 'permission', draft: 'draft', agentId: 'agent_id', role: 'role' }
    this.update('conversations', id, patch, columns, touch ? 'updated_at' : null)
    return this.conversation(id)
  }
  /** Moves a conversation into its own copy of the project, or records what that copy was last compared with. */
  setWorkspace(id: string, workspace: string, baseTree: string, groupId: string | null): void {
    this.db.run('UPDATE conversations SET workspace = ?, base_tree = ?, group_id = ? WHERE id = ?', workspace, baseTree, groupId, id)
  }
  baseTree(id: string): string | null {
    return (this.db.get('SELECT base_tree AS t FROM conversations WHERE id = ?', id)?.t as string | null) ?? null
  }
  deleteConversation(id: string): void {
    this.db.run('DELETE FROM conversations WHERE id = ?', id)
  }
  pendingHandover(id: string): string | null {
    return (this.db.get('SELECT pending_handover AS h FROM conversations WHERE id = ?', id)?.h as string | null) ?? null
  }
  setPendingHandover(id: string, text: string | null): void {
    this.db.run('UPDATE conversations SET pending_handover = ? WHERE id = ?', text, id)
  }

  session(conversationId: string, agentId: string): { providerSessionId: string; sentMemories: string[] } | null {
    const row = this.db.get('SELECT * FROM sessions WHERE conversation_id = ? AND agent_id = ?', conversationId, agentId)
    return row ? { providerSessionId: row.provider_session_id as string, sentMemories: JSON.parse(row.sent_memories as string) as string[] } : null
  }
  saveSession(conversationId: string, agentId: string, providerSessionId: string, sentMemories: string[]): void {
    this.db.run(
      `INSERT INTO sessions VALUES (?, ?, ?, ?, ?) ON CONFLICT(conversation_id, agent_id)
       DO UPDATE SET provider_session_id = excluded.provider_session_id, sent_memories = excluded.sent_memories, updated_at = excluded.updated_at`,
      conversationId, agentId, providerSessionId, JSON.stringify(sentMemories), Date.now()
    )
  }
  dropSession(conversationId: string, agentId: string): void {
    this.db.run('DELETE FROM sessions WHERE conversation_id = ? AND agent_id = ?', conversationId, agentId)
  }

  // Messages -------------------------------------------------------------
  messages(conversationId: string, before: number | null = null, limit = 100): Message[] {
    const rows = this.db.all(
      'SELECT * FROM (SELECT *, rowid AS rid FROM messages WHERE conversation_id = ? AND created_at < ? ORDER BY created_at DESC, rid DESC LIMIT ?) ORDER BY created_at, rid',
      conversationId, before ?? Number.MAX_SAFE_INTEGER, limit
    )
    return rows.map((r) => toMessage(r, this.attachments(r.id as string)))
  }
  private attachments(messageId: string): Attachment[] {
    return this.db.all('SELECT id, name, mime, size FROM attachments WHERE message_id = ?', messageId) as unknown as Attachment[]
  }
  attachment(id: string): Attachment | null {
    return (this.db.get('SELECT id, name, mime, size FROM attachments WHERE id = ?', id) as unknown as Attachment) ?? null
  }
  saveMessage(m: Message): void {
    this.db.run(
      `INSERT INTO messages VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET content = excluded.content, status = excluded.status, model = excluded.model, first_word_ms = excluded.first_word_ms`,
      m.id, m.conversationId, m.turnId, m.role, m.agentId, m.content, m.status, m.createdAt, m.model ?? null, m.firstWordMs ?? null
    )
    for (const a of m.attachments) {
      this.db.run('INSERT OR IGNORE INTO attachments VALUES (?, ?, ?, ?, ?)', a.id, m.id, a.name, a.mime, a.size)
    }
  }

  // Events ---------------------------------------------------------------
  saveEvent(e: ActivityEvent): void {
    this.db.run(
      `INSERT INTO events VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET title = excluded.title, status = excluded.status, ended_at = excluded.ended_at, detail = excluded.detail`,
      e.id, e.projectId, e.conversationId, e.turnId, e.agentId, e.kind, e.title, e.status, e.startedAt, e.endedAt, JSON.stringify(e.detail)
    )
  }
  conversationEvents(conversationId: string, limit = 2000): ActivityEvent[] {
    return this.db.all('SELECT * FROM (SELECT *, rowid AS rid FROM events WHERE conversation_id = ? ORDER BY started_at DESC, rid DESC LIMIT ?) ORDER BY started_at, rid', conversationId, limit).map(toEvent)
  }
  timeline(q: TimelineQuery): ActivityEvent[] {
    const where = ['project_id = ?']
    const params: SQLInputValue[] = [q.projectId]
    const add = (sql: string, value: SQLInputValue | undefined): void => {
      if (value === undefined || value === '') return
      where.push(sql)
      params.push(value)
    }
    add('kind = ?', q.kind)
    add('agent_id = ?', q.agentId)
    add('status = ?', q.status)
    add('started_at >= ?', q.since)
    add('started_at < ?', q.before)
    if (q.text) {
      const like = `%${q.text.replace(/[\\%_]/g, '\\$&')}%`
      where.push("(title LIKE ? ESCAPE '\\' OR detail LIKE ? ESCAPE '\\')")
      params.push(like, like)
    }
    return this.db.all(`SELECT * FROM events WHERE ${where.join(' AND ')} ORDER BY started_at DESC, rowid DESC LIMIT ?`, ...params, q.limit ?? 200).map(toEvent)
  }
  /** Anything still marked as running belongs to a process that died with the previous app run. */
  closeInterrupted(): void {
    const now = Date.now()
    this.db.run("UPDATE messages SET status = 'cancelled' WHERE status = 'streaming'")
    this.db.run("UPDATE events SET status = 'cancelled', ended_at = ? WHERE status IN ('running','waiting')", now)
  }

  // Checkpoints and changes ----------------------------------------------
  saveCheckpoint(turnId: string, projectId: string, conversationId: string, agentId: string, beforeTree: string, root: string | null = null): void {
    this.db.run('INSERT INTO checkpoints(turn_id, project_id, conversation_id, agent_id, before_tree, created_at, root) VALUES (?, ?, ?, ?, ?, ?, ?)', turnId, projectId, conversationId, agentId, beforeTree, Date.now(), root)
  }
  completeCheckpoint(turnId: string, afterTree: string, changes: { path: string; kind: FileChange['kind']; additions: number; deletions: number }[]): void {
    this.db.transaction(() => {
      this.db.run('UPDATE checkpoints SET after_tree = ? WHERE turn_id = ?', afterTree, turnId)
      for (const c of changes) {
        this.db.run('INSERT INTO file_changes(id, turn_id, path, kind, additions, deletions) VALUES (?, ?, ?, ?, ?, ?)', randomUUID(), turnId, c.path, c.kind, c.additions, c.deletions)
      }
    })
  }
  private static readonly CHANGE_SQL = `SELECT f.*, c.project_id, c.conversation_id, c.agent_id, c.created_at, c.root FROM file_changes f JOIN checkpoints c ON c.turn_id = f.turn_id`
  changes(conversationId: string): FileChange[] {
    return this.db.all(`${Store.CHANGE_SQL} WHERE c.conversation_id = ? ORDER BY c.created_at DESC, f.path`, conversationId).map(toChange)
  }
  change(id: string): { change: FileChange; checkpoint: CheckpointRow } {
    const row = this.db.get(`${Store.CHANGE_SQL} WHERE f.id = ?`, id)
    if (!row) throw new Error('Change not found')
    const change = toChange(row)
    const cp = this.db.get('SELECT * FROM checkpoints WHERE turn_id = ?', change.turnId)!
    return { change, checkpoint: { turnId: change.turnId, projectId: change.projectId, beforeTree: cp.before_tree as string, afterTree: cp.after_tree as string | null, root: cp.root as string | null } }
  }
  setReverted(id: string): void {
    this.db.run('UPDATE file_changes SET reverted = 1 WHERE id = ?', id)
  }

  // Memory ---------------------------------------------------------------
  memories(projectId: string, query = '', includeArchived = false): Memory[] {
    const archived = includeArchived ? '' : 'AND m.archived = 0'
    const match = ftsQuery(query, 'all')
    if (!match) {
      return this.db.all(`SELECT m.* FROM memories m WHERE project_id = ? ${archived} ORDER BY pinned DESC, updated_at DESC`, projectId).map(toMemory)
    }
    return this.db.all(
      `SELECT m.* FROM memories_fts JOIN memories m ON m.rowid = memories_fts.rowid WHERE memories_fts MATCH ? AND m.project_id = ? ${archived} ORDER BY m.pinned DESC, bm25(memories_fts)`,
      match, projectId
    ).map(toMemory)
  }
  /** Shareable memories for a prompt: pinned first, then by relevance. Always scoped to one project. */
  relevantMemories(projectId: string, prompt: string, limit = 12): Memory[] {
    const usable = 'm.project_id = ? AND m.archived = 0 AND m.outdated = 0 AND m.shared = 1'
    const pinned = this.db.all(`SELECT m.* FROM memories m WHERE ${usable} AND m.pinned = 1 ORDER BY m.updated_at DESC`, projectId).map(toMemory)
    const match = ftsQuery(prompt, 'any')
    const ranked = match
      ? this.db.all(
          `SELECT m.* FROM memories_fts JOIN memories m ON m.rowid = memories_fts.rowid WHERE memories_fts MATCH ? AND ${usable} AND m.pinned = 0 ORDER BY bm25(memories_fts) LIMIT ?`,
          match, projectId, limit
        ).map(toMemory)
      : []
    return [...pinned, ...ranked]
  }
  /** Embeddings that still match the memory they were made from. */
  memoryVectors(projectId: string, model: string): Map<string, Float32Array> {
    const rows = this.db.all('SELECT v.memory_id, v.vector FROM memory_vectors v JOIN memories m ON m.id = v.memory_id WHERE m.project_id = ? AND v.model = ? AND v.memory_updated_at = m.updated_at', projectId, model)
    return new Map(rows.map((r) => [r.memory_id as string, new Float32Array(new Uint8Array(r.vector as Uint8Array).buffer)]))
  }
  saveMemoryVector(memory: Memory, model: string, vector: Float32Array): void {
    this.db.run('INSERT OR REPLACE INTO memory_vectors VALUES (?, ?, ?, ?)', memory.id, model, memory.updatedAt, new Uint8Array(vector.buffer))
  }
  shareableMemories(projectId: string): Memory[] {
    return this.memories(projectId).filter((m) => !m.outdated && m.shared)
  }
  memory(id: string): Memory {
    const row = this.db.get('SELECT * FROM memories WHERE id = ?', id)
    if (!row) throw new Error('Memory not found')
    return toMemory(row)
  }
  createMemory(projectId: string, input: MemoryInput, source: Memory['source'], agentId: string | null = null, conversationId: string | null = null): Memory {
    const id = randomUUID()
    const now = Date.now()
    this.db.run(
      'INSERT INTO memories(id, project_id, category, title, content, source, agent_id, conversation_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, projectId, input.category, input.title, input.content, source, agentId, conversationId, now, now
    )
    return this.memory(id)
  }
  updateMemory(id: string, patch: MemoryPatch): Memory {
    this.update('memories', id, patch, { category: 'category', title: 'title', content: 'content', pinned: 'pinned', archived: 'archived', outdated: 'outdated', shared: 'shared' }, 'updated_at')
    return this.memory(id)
  }
  deleteMemory(id: string): void {
    this.db.run('DELETE FROM memories WHERE id = ?', id)
  }

  // Tasks ----------------------------------------------------------------
  tasks(projectId: string): Task[] {
    return this.db.all('SELECT * FROM tasks WHERE project_id = ? ORDER BY created_at DESC', projectId).map(toTask)
  }
  createTask(projectId: string, input: Pick<Task, 'title' | 'description' | 'priority'>): Task {
    const id = randomUUID()
    this.db.run('INSERT INTO tasks(id, project_id, title, description, status, priority, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', id, projectId, input.title, input.description, 'todo', input.priority, Date.now())
    return toTask(this.db.get('SELECT * FROM tasks WHERE id = ?', id)!)
  }
  updateTask(id: string, patch: Partial<Pick<Task, 'title' | 'description' | 'priority' | 'status' | 'agentId' | 'conversationId'>>): Task {
    this.update('tasks', id, patch, { title: 'title', description: 'description', priority: 'priority', status: 'status', agentId: 'agent_id', conversationId: 'conversation_id' }, null)
    if (patch.status) this.db.run('UPDATE tasks SET completed_at = ? WHERE id = ?', patch.status === 'completed' ? Date.now() : null, id)
    const row = this.db.get('SELECT * FROM tasks WHERE id = ?', id)
    if (!row) throw new Error('Task not found')
    return toTask(row)
  }
  deleteTask(id: string): void {
    this.db.run('DELETE FROM tasks WHERE id = ?', id)
  }

  // Usage and privacy ----------------------------------------------------
  requests(agentId: string, day: string): { model: string; requests: number }[] {
    return this.db.all('SELECT model, requests FROM request_counts WHERE agent_id = ? AND day = ? ORDER BY model', agentId, day) as unknown as { model: string; requests: number }[]
  }
  setRequests(agentId: string, day: string, model: string, requests: number): void {
    this.db.run('DELETE FROM request_counts WHERE day < ?', day)
    this.db.run('INSERT OR REPLACE INTO request_counts VALUES (?, ?, ?, ?)', agentId, day, model, requests)
  }
  /** Another key may belong to another project, with its own limits. */
  clearRequests(agentId: string): void {
    this.db.run('DELETE FROM request_counts WHERE agent_id = ?', agentId)
  }
  saveUsage(turnId: string, conversationId: string, agentId: string, usage: Usage): void {
    this.db.run('INSERT OR REPLACE INTO usage_records VALUES (?, ?, ?, ?, ?)', turnId, conversationId, agentId, JSON.stringify(usage), Date.now())
  }
  count(table: 'conversations' | 'messages' | 'memories' | 'events'): number {
    return Number(this.db.get(`SELECT count(*) AS n FROM ${table}`)!.n)
  }
  clear(what: 'conversations' | 'memories' | 'checkpoints'): void {
    this.db.run(`DELETE FROM ${what}`)
    if (what === 'conversations') this.db.run('DELETE FROM events')
    this.db.exec('VACUUM')
  }
  purgeOlderThan(days: number): void {
    const cutoff = Date.now() - days * 86_400_000
    this.db.run('DELETE FROM conversations WHERE updated_at < ?', cutoff)
    this.db.run('DELETE FROM events WHERE started_at < ?', cutoff)
  }

  private update(table: string, id: string, patch: object, columns: Record<string, string>, touch: string | null): void {
    const sets: string[] = []
    const params: SQLInputValue[] = []
    for (const [key, value] of Object.entries(patch)) {
      const column = columns[key]
      if (!column || value === undefined) continue
      sets.push(`${column} = ?`)
      params.push(typeof value === 'boolean' ? Number(value) : (value as SQLInputValue))
    }
    if (touch) {
      sets.push(`${touch} = ?`)
      params.push(Date.now())
    }
    if (sets.length > 0) this.db.run(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`, ...params, id)
  }
}
