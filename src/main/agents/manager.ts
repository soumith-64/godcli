import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { extname, join, relative, sep } from 'node:path'
import type {
  ActivityEvent, AgentInfo, ApprovalDecision, ApprovalRequest, Attachment, Conversation, FileChange, Handover, Message, PendingAttachment,
  PushEvent, PushEvents, Settings
} from '@shared/types'
import { CONTINUE_PROMPT } from '@shared/types'
import type { Store } from '../db/store'
import type { Checkpoints } from '../services/checkpoints'
import type { Credentials } from '../services/credentials'
import { shellEnv, which } from '../services/exec'
import { log } from '../services/logger'
import { buildHandover, memoryBlock, selectMemories, turnMemory } from '../services/memory'
import { evaluate, isInside } from '../services/policy'
import { redact } from '../services/redact'
import { acpAdapter, ANTIGRAVITY, COPILOT, GEMINI } from './acp'
import { claudeAdapter } from './claude'
import { codexAdapter } from './codex'
import { directAdapters, type Kept } from './direct'
import type { AdapterContext, AgentAdapter, AgentEvent, AgentSession, ApprovalAsk, SessionHost, TurnOutcome } from './types'

export type Push = <E extends PushEvent>(event: E, payload: PushEvents[E]) => void

interface Live {
  session: AgentSession
  agentId: string
  /** Settings the provider session was opened with; a change reopens it. */
  signature: string
}
interface Turn {
  id: string
  conversation: Conversation
  root: string
  message: Message
  events: Map<string, ActivityEvent>
  startedAt: number
  saveTimer: NodeJS.Timeout | null
  /** Where the text after the latest step begins: the agent's closing answer. */
  answerFrom: number
  cancelled: boolean
}

export class AgentManager {
  private adapters = new Map<string, AgentAdapter>()
  private info = new Map<string, AgentInfo>()
  private readonly live = new Map<string, Live>()
  private readonly turns = new Map<string, Turn>()
  private readonly approvals = new Map<string, { request: ApprovalRequest; resolve: (d: ApprovalDecision) => void }>()
  private readonly keptWires = new Map<string, Kept>()
  private readonly sessionGrants = new Map<string, Set<string>>()

  constructor(
    private readonly store: Store,
    private readonly checkpoints: Checkpoints,
    private readonly credentials: Credentials,
    private readonly attachmentDir: string,
    private readonly version: string,
    private readonly push: Push
  ) {
    this.loadAdapters()
  }

  // Registry -------------------------------------------------------------
  private context(): AdapterContext {
    return {
      version: this.version,
      key: (id) => this.credentials.get(id),
      executable: (id, name) => {
        const override = this.store.settings().executableOverrides[id]
        if (override) return existsSync(override) ? override : null
        return name.includes('/') || name.includes('\\') ? (existsSync(name) ? name : null) : which(name)
      },
      env: (id, apiKeyEnv) => {
        const env = { ...shellEnv() }
        const key = apiKeyEnv ? this.credentials.get(id) : null
        if (apiKeyEnv && key) env[apiKeyEnv] = key
        return env
      }
    }
  }
  loadAdapters(): void {
    const ctx = this.context()
    const list = [claudeAdapter(ctx), codexAdapter(ctx), ...directAdapters(ctx, this.keptWires, this.store.settings().customProviders), acpAdapter(ctx, GEMINI), acpAdapter(ctx, ANTIGRAVITY), acpAdapter(ctx, COPILOT)]
    for (const c of this.store.settings().customAgents) {
      list.push(acpAdapter(ctx, {
        id: c.id, name: c.name, provider: 'Custom', theme: 'neurodesk', description: `Agent Client Protocol: ${c.command} ${c.args.join(' ')}`.trim(),
        bin: c.command, args: c.args, installHelp: { command: c.command, url: 'https://agentclientprotocol.com' }, loginCommand: null, apiKeyEnv: null, notice: null
      }))
    }
    this.adapters = new Map(list.map((a) => [a.id, a]))
    for (const id of this.info.keys()) if (!this.adapters.has(id)) this.info.delete(id)
  }
  private adapter(id: string): AgentAdapter {
    const adapter = this.adapters.get(id)
    if (!adapter) throw new Error('That agent is no longer set up')
    return adapter
  }

  list(): AgentInfo[] {
    return [...this.adapters.values()].map((a) => {
      const known = this.info.get(a.id)
      return {
        id: a.id, name: a.name, provider: a.provider, theme: a.theme, description: a.description, capabilities: a.capabilities, setup: a.setup,
        installHelp: a.installHelp, loginCommand: a.loginCommand, apiKeyEnv: a.apiKeyEnv, notice: a.notice, custom: /^(custom|key):/.test(a.id),
        installed: known?.installed ?? false, version: known?.version ?? null, executable: known?.executable ?? null, auth: known?.auth ?? 'unknown',
        authDetail: known?.authDetail ?? null, connected: known?.connected ?? false, models: known?.models ?? [], error: known?.error ?? null,
        hasApiKey: a.apiKeyEnv !== null && this.credentials.has(a.id),
        activeSessions: [...this.live.values()].filter((l) => l.agentId === a.id).length
      }
    })
  }
  private patchInfo(id: string, patch: Partial<AgentInfo>): void {
    const current = this.list().find((a) => a.id === id)
    if (!current) return
    this.info.set(id, { ...current, ...patch })
    this.push('agents:updated', this.list())
  }
  async refresh(): Promise<AgentInfo[]> {
    this.loadAdapters()
    await Promise.all([...this.adapters.values()].map(async (a) => {
      try {
        const { models, ...found } = await a.detect()
        this.patchInfo(a.id, { ...found, ...(models ? { models } : {}), error: found.error ?? null, ...(found.installed ? {} : { connected: false }) })
      } catch (error) {
        log.error(a.id, error)
        this.patchInfo(a.id, { error: (error as Error).message })
      }
    }))
    return this.list()
  }
  async connect(id: string): Promise<AgentInfo[]> {
    const adapter = this.adapter(id)
    try {
      const probe = await adapter.probe()
      this.patchInfo(id, { ...probe, installed: true, connected: probe.auth !== 'signed-out', error: null })
      log.info(id, `Connected, ${probe.models?.length ?? 0} models reported`)
    } catch (error) {
      log.error(id, error)
      this.patchInfo(id, { connected: false, error: redact((error as Error).message) })
    }
    return this.list()
  }
  disconnect(id: string): AgentInfo[] {
    for (const [conversationId, live] of this.live) {
      if (live.agentId !== id) continue
      void this.interrupt(conversationId)
      live.session.close()
      this.live.delete(conversationId)
    }
    this.patchInfo(id, { connected: false })
    return this.list()
  }
  async login(id: string): Promise<{ url: string | null; command: string | null }> {
    const adapter = this.adapter(id)
    return adapter.login ? { url: await adapter.login(), command: adapter.loginCommand } : { url: null, command: adapter.loginCommand }
  }
  /** A provider the person removed must not leave its key behind. */
  forgetRemovedKeys(): void {
    const kept = new Set(this.store.settings().customProviders.map((p) => p.id))
    for (const name of this.credentials.names()) if (name.startsWith('key:') && !kept.has(name)) this.credentials.set(name, null)
  }
  async setApiKey(id: string, key: string | null): Promise<AgentInfo[]> {
    const adapter = this.adapter(id)
    if (!adapter.apiKeyEnv) throw new Error('This agent does not take an API key here')
    this.credentials.set(id, key)
    this.disconnect(id)
    if (adapter.setup === 'key') {
      this.patchInfo(id, { ...(await adapter.detect()), auth: 'unknown', authDetail: null, models: [], error: null })
      // Listing the models shows at once whether the key works, and uses no tokens.
      if (key) await this.connect(id)
    }
    return this.list()
  }

  // Turns ----------------------------------------------------------------
  running(): string[] {
    return [...this.turns.keys()]
  }

  async send(conversationId: string, text: string, pending: PendingAttachment[], takingOver = false): Promise<void> {
    if (this.turns.has(conversationId)) throw new Error('The agent is still working on the previous message')
    let conversation = this.store.conversation(conversationId)
    const project = this.store.projects().find((p) => p.id === conversation.projectId)
    if (!project || !existsSync(project.path)) throw new Error('The project folder is missing')
    const adapter = this.adapter(conversation.agentId)
    const settings = this.store.settings()

    const turnId = randomUUID()
    const now = Date.now()
    const turn: Turn = {
      id: turnId, conversation, root: project.path, events: new Map(), startedAt: now, saveTimer: null, answerFrom: 0, cancelled: false,
      message: { id: randomUUID(), conversationId, turnId, role: 'assistant', agentId: adapter.id, content: '', status: 'streaming', createdAt: now + 1, attachments: [] }
    }
    // Reserved before the first await so a second click cannot start a second turn.
    this.turns.set(conversationId, turn)
    this.push('turn:state', { conversationId, running: true, startedAt: now })
    let outcome: TurnOutcome = { status: 'error', error: 'The turn did not finish' }
    let memoryIds: string[] = []
    let before: string | null = null
    try {
      const { attachments, images } = await this.storeAttachments(pending)
      const user: Message = { id: randomUUID(), conversationId, turnId, role: 'user', agentId: adapter.id, content: text, status: 'complete', createdAt: now, attachments }
      this.store.saveMessage(user)
      this.push('message:upsert', user)
      conversation = this.store.updateConversation(conversationId, { draft: '', ...(conversation.title === 'New conversation' ? { title: titleFrom(text) } : {}) }, true)
      turn.conversation = conversation
      this.push('conversation:upsert', conversation)
      this.event(turn, { kind: 'prompt', title: titleFrom(text), status: 'done', endedAt: now, detail: { text: text.slice(0, 4000) } })
      this.store.saveMessage(turn.message)
      this.push('message:upsert', turn.message)

      before = settings.checkpoints ? await this.snapshot(turn) : null
      const session = await this.ensureSession(conversation, project.path, adapter)
      if (turn.cancelled) outcome = { status: 'cancelled' }
      else {
        const known = this.store.session(conversationId, adapter.id)
        const memories = settings.memoryBlockedAgents.includes(adapter.id)
          ? []
          : selectMemories(this.store.relevantMemories(project.id, text), known?.sentMemories ?? [], settings.memoryBudget)
        memoryIds = memories.map((m) => m.id)
        if (memories.length > 0) {
          this.event(turn, { kind: 'memory', title: `Shared ${memories.length} ${memories.length === 1 ? 'memory' : 'memories'} with ${adapter.name}`, status: 'done', endedAt: Date.now(), detail: { text: memories.map((m) => m.title).join('\n') } })
        }
        const handover = this.store.pendingHandover(conversationId)
        const prompt = [handover, memoryBlock(memories), text].filter(Boolean).join('\n\n')
        outcome = await session.send({ text: prompt, images })
        if (session.providerSessionId && outcome.status !== 'error') {
          this.store.saveSession(conversationId, adapter.id, session.providerSessionId, [...(known?.sentMemories ?? []), ...memoryIds])
          if (handover) this.store.setPendingHandover(conversationId, null)
        }
        if (outcome.status === 'complete') this.patchInfo(adapter.id, { connected: true, auth: 'signed-in', error: null })
      }
    } catch (error) {
      outcome = turn.cancelled ? { status: 'cancelled' } : { status: 'error', error: (error as Error).message }
    } finally {
      await this.finishTurn(turn, adapter, text, outcome, before, settings)
    }
    // One takeover for each request, so two limited agents cannot pass it back and forth.
    if (outcome.limit && !turn.cancelled && !takingOver) await this.takeOver(conversationId, adapter, settings.limitFallback)
  }

  private async takeOver(conversationId: string, from: AgentAdapter, to: string | null): Promise<void> {
    if (!to || to === from.id || !this.adapters.has(to)) return
    const info = this.list().find((a) => a.id === to)!
    if (!info.installed || info.auth === 'signed-out') {
      this.push('notice', { level: 'warn', text: `${from.name} reached a usage limit, and ${info.name} is not ready to take over.` })
      return
    }
    this.push('notice', { level: 'info', text: `${from.name} reached a usage limit. ${info.name} is carrying on.` })
    this.switchAgent(conversationId, to, this.handover(conversationId).text)
    await this.send(conversationId, CONTINUE_PROMPT, [], true)
  }

  private async finishTurn(turn: Turn, adapter: AgentAdapter, prompt: string, outcome: TurnOutcome, before: string | null, settings: Settings): Promise<void> {
    const conversationId = turn.conversation.id
    if (turn.saveTimer) clearTimeout(turn.saveTimer)
    this.dropApprovals(conversationId)
    const now = Date.now()
    try {
      for (const e of turn.events.values()) {
        if (e.status !== 'running' && e.status !== 'waiting') continue
        this.saveEvent({ ...e, status: outcome.status === 'complete' ? 'done' : 'cancelled', endedAt: now })
      }
      if (outcome.status === 'error') {
        const error = redact(outcome.error ?? 'Unknown error')
        log.error(adapter.id, error)
        this.event(turn, { kind: 'error', title: outcome.limit ? `${adapter.name} reached a usage limit` : `${adapter.name} stopped with an error`, status: 'failed', endedAt: now, detail: { output: error } })
      }
      const answer = turn.message.content.slice(turn.answerFrom).trim()
      turn.message = { ...turn.message, content: turn.message.content.trim(), status: outcome.status }
      this.store.saveMessage(turn.message)
      this.push('message:upsert', turn.message)

      const changes = before ? await this.recordChanges(turn, before) : []
      if (settings.automaticMemory && outcome.status === 'complete') {
        const memory = turnMemory(prompt === CONTINUE_PROMPT ? turn.conversation.title : prompt, answer, changes, [...turn.events.values()])
        if (memory) {
          this.store.createMemory(turn.conversation.projectId, memory, 'automatic', adapter.id, conversationId)
          this.event(turn, { kind: 'memory', title: `Remembered: ${memory.title}`, status: 'done', endedAt: Date.now(), detail: { text: memory.content } })
        }
      }
    } catch (error) {
      // The conversation may have been deleted while the agent was finishing.
      log.error('turn', error)
    } finally {
      this.turns.delete(conversationId)
      this.push('turn:state', { conversationId, running: false, startedAt: null })
      this.push('agents:updated', this.list())
    }
  }

  async interrupt(conversationId: string): Promise<void> {
    const turn = this.turns.get(conversationId)
    if (!turn) return
    turn.cancelled = true
    this.dropApprovals(conversationId)
    const live = this.live.get(conversationId)
    try {
      await live?.session.interrupt()
    } catch (error) {
      // An agent that will not stop politely is ended; its session can still be resumed later.
      log.error('interrupt', error)
      live?.session.close()
      this.live.delete(conversationId)
    }
  }

  private async ensureSession(conversation: Conversation, cwd: string, adapter: AgentAdapter): Promise<AgentSession> {
    const signature = JSON.stringify([conversation.model, conversation.effort, conversation.permission])
    const current = this.live.get(conversation.id)
    if (current && current.agentId === adapter.id && current.signature === signature) return current.session
    if (current) {
      this.live.delete(conversation.id)
      current.session.close()
    }
    const saved = this.store.session(conversation.id, adapter.id)
    let opened: AgentSession | null = null
    const session = await adapter.open(
      { cwd, model: conversation.model, effort: conversation.effort, permission: conversation.permission, resumeId: saved?.providerSessionId ?? null },
      this.host(conversation.id, adapter, () => {
        if (this.live.get(conversation.id)?.session === opened) this.live.delete(conversation.id)
        this.push('agents:updated', this.list())
      })
    )
    opened = session
    if (saved && !session.resumed) {
      // The provider lost its copy, so it has none of the earlier context, including shared memories.
      this.store.dropSession(conversation.id, adapter.id)
      if (!this.store.pendingHandover(conversation.id)) this.store.setPendingHandover(conversation.id, this.handover(conversation.id).text)
    }
    this.live.set(conversation.id, { session, agentId: adapter.id, signature })
    this.push('agents:updated', this.list())
    return session
  }

  private host(conversationId: string, adapter: AgentAdapter, closed: () => void): SessionHost {
    return {
      emit: (event) => {
        const turn = this.turns.get(conversationId)
        if (turn) this.handle(turn, event)
      },
      approve: (ask) => this.approve(conversationId, adapter.id, ask),
      log: (line) => { if (line.trim()) log.info(adapter.id, line) },
      closed
    }
  }

  private handle(turn: Turn, event: AgentEvent): void {
    const conversationId = turn.conversation.id
    switch (event.type) {
      case 'text':
        // Paragraph breaks between message blocks are only useful after some text.
        if (!turn.message.content && !event.text.trim()) return
        turn.message.content += event.text
        this.push('message:delta', { conversationId, messageId: turn.message.id, text: event.text })
        turn.saveTimer ??= setTimeout(() => {
          turn.saveTimer = null
          this.store.saveMessage(turn.message)
        }, 1000)
        break
      case 'tool-start': {
        const files = event.detail.files?.map((f) => (isInside(turn.root, f) ? relative(turn.root, f).replaceAll('\\', '/') || '.' : f))
        const existing = turn.events.get(event.callId)
        if (existing) break
        turn.answerFrom = turn.message.content.length
        this.event(turn, { kind: event.kind, title: event.title, status: 'running', endedAt: null, detail: { ...event.detail, ...(files ? { files } : {}) } }, event.callId)
        break
      }
      case 'tool-output': {
        const e = turn.events.get(event.callId)
        if (!e) break
        e.detail = { ...e.detail, output: ((e.detail.output ?? '') + event.text).slice(-60_000) }
        this.push('activity:upsert', { ...e, detail: { ...e.detail, output: redact(e.detail.output!) } })
        break
      }
      case 'tool-end': {
        const e = turn.events.get(event.callId)
        if (!e) break
        const { files: _files, ...detail } = event.detail ?? {}
        this.saveEvent({ ...e, status: event.ok ? 'done' : 'failed', endedAt: Date.now(), detail: { ...e.detail, ...detail } }, turn, event.callId)
        break
      }
      case 'plan':
        this.push('turn:plan', { conversationId, steps: event.steps })
        break
      case 'usage':
        this.store.saveUsage(turn.id, conversationId, turn.conversation.agentId, event.usage)
        this.push('turn:usage', { conversationId, usage: event.usage })
        break
      case 'notice':
        this.push('notice', { level: event.level, text: event.text })
        break
    }
  }

  private event(turn: Turn, e: Pick<ActivityEvent, 'kind' | 'title' | 'status' | 'endedAt' | 'detail'>, key: string = randomUUID()): void {
    this.saveEvent({
      id: randomUUID(), projectId: turn.conversation.projectId, conversationId: turn.conversation.id, turnId: turn.id, agentId: turn.conversation.agentId,
      startedAt: Date.now(), ...e
    }, turn, key)
  }
  private saveEvent(e: ActivityEvent, turn?: Turn, key?: string): void {
    const detail = { ...e.detail }
    for (const field of ['output', 'command', 'text'] as const) if (detail[field]) detail[field] = redact(detail[field])
    const safe = { ...e, title: redact(e.title).slice(0, 300), detail }
    if (turn && key) turn.events.set(key, safe)
    this.store.saveEvent(safe)
    this.push('activity:upsert', safe)
  }

  // Approvals ------------------------------------------------------------
  listApprovals(): ApprovalRequest[] {
    return [...this.approvals.values()].map((a) => a.request)
  }
  private approve(conversationId: string, agentId: string, ask: ApprovalAsk): Promise<ApprovalDecision> {
    const turn = this.turns.get(conversationId)
    if (!turn || turn.cancelled) return Promise.resolve('cancel')
    ask = { ...ask, title: ask.title.replaceAll(turn.root + sep, '') }
    const verdict = evaluate(turn.conversation.permission, ask, turn.root)
    if (verdict.action === 'allow') return Promise.resolve('once')
    if (verdict.action === 'deny') {
      this.event(turn, { kind: 'approval', title: `Blocked: ${ask.title}`, status: 'failed', endedAt: Date.now(), detail: { text: verdict.reason ?? '' } })
      return Promise.resolve('reject')
    }
    // Session approval covers all edits inside the project, or one exact command; high-risk actions always ask.
    const grant = ask.kind === 'edit' ? 'edit' : `${ask.kind}:${ask.command ?? ask.title}`
    if (verdict.risk === 'normal' && this.sessionGrants.get(conversationId)?.has(grant)) return Promise.resolve('once')

    const request: ApprovalRequest = {
      id: randomUUID(), conversationId, projectId: turn.conversation.projectId, agentId, kind: ask.kind, title: ask.title, detail: ask.detail,
      risk: verdict.risk, createdAt: Date.now(), ...(verdict.reason || ask.reason ? { reason: verdict.reason ?? ask.reason! } : {})
    }
    const key = randomUUID()
    this.event(turn, { kind: 'approval', title: ask.title, status: 'waiting', endedAt: null, detail: { text: ask.detail.slice(0, 4000) } }, key)
    return new Promise((resolve) => {
      this.approvals.set(request.id, {
        request,
        resolve: (chosen) => {
          this.approvals.delete(request.id)
          this.push('approval:resolved', { id: request.id })
          const decision = chosen === 'session' && verdict.risk === 'high' ? 'once' : chosen
          if (decision === 'session') this.sessionGrants.set(conversationId, (this.sessionGrants.get(conversationId) ?? new Set()).add(grant))
          const e = turn.events.get(key)!
          this.saveEvent({ ...e, status: decision === 'reject' || decision === 'cancel' ? 'cancelled' : 'done', endedAt: Date.now() }, turn, key)
          // The provider is told "once" so that every later action still passes through this policy.
          resolve(decision === 'session' ? 'once' : decision)
          if (decision === 'cancel') void this.interrupt(conversationId)
        }
      })
      this.push('approval:request', request)
    })
  }
  resolveApproval(id: string, decision: ApprovalDecision): void {
    this.approvals.get(id)?.resolve(decision)
  }
  private dropApprovals(conversationId: string): void {
    for (const a of [...this.approvals.values()]) {
      if (a.request.conversationId !== conversationId) continue
      this.approvals.delete(a.request.id)
      this.push('approval:resolved', { id: a.request.id })
      a.resolve('cancel')
    }
  }

  // Checkpoints ----------------------------------------------------------
  private async snapshot(turn: Turn): Promise<string | null> {
    try {
      const tree = await this.checkpoints.snapshot(turn.conversation.projectId, turn.root)
      this.store.saveCheckpoint(turn.id, turn.conversation.projectId, turn.conversation.id, turn.conversation.agentId, tree)
      return tree
    } catch (error) {
      log.error('checkpoint', error)
      this.push('notice', { level: 'warn', text: 'No checkpoint was made, so changes from this message cannot be reviewed or undone here. Is Git installed?' })
      return null
    }
  }
  private async recordChanges(turn: Turn, before: string): Promise<FileChange[]> {
    const { projectId, id } = turn.conversation
    const after = await this.checkpoints.snapshot(projectId, turn.root)
    const found = await this.checkpoints.compare(projectId, turn.root, before, after)
    this.store.completeCheckpoint(turn.id, after, found)
    const all = this.store.changes(id)
    this.push('turn:changes', { conversationId: id, changes: all })
    return all.filter((c) => c.turnId === turn.id)
  }

  // Attachments ----------------------------------------------------------
  private async storeAttachments(pending: PendingAttachment[]): Promise<{ attachments: Attachment[]; images: { path: string; mime: string; base64: string }[] }> {
    await mkdir(this.attachmentDir, { recursive: true })
    const attachments: Attachment[] = []
    const images: { path: string; mime: string; base64: string }[] = []
    for (const p of pending) {
      const id = randomUUID()
      const data = Buffer.from(p.data, 'base64')
      const path = this.attachmentPath(id, p.name)
      await writeFile(path, data, { mode: 0o600 })
      attachments.push({ id, name: p.name, mime: p.mime, size: data.length })
      images.push({ path, mime: p.mime, base64: p.data })
    }
    return { attachments, images }
  }
  private attachmentPath(id: string, name: string): string {
    return join(this.attachmentDir, `${id}${extname(name).replace(/[^.\w]/g, '')}`)
  }
  async attachmentData(id: string): Promise<string | null> {
    const a = this.store.attachment(id)
    if (!a) return null
    const data = await readFile(this.attachmentPath(a.id, a.name)).catch(() => null)
    return data ? `data:${a.mime};base64,${data.toString('base64')}` : null
  }
  async forget(conversationId: string): Promise<void> {
    await this.interrupt(conversationId)
    this.live.get(conversationId)?.session.close()
    this.live.delete(conversationId)
    this.sessionGrants.delete(conversationId)
    for (const [agentId, kept] of this.keptWires) {
      const saved = this.store.session(conversationId, agentId)
      if (saved) kept.delete(saved.providerSessionId)
    }
    for (const m of this.store.messages(conversationId, null, 100_000)) {
      for (const a of m.attachments) await rm(this.attachmentPath(a.id, a.name), { force: true })
    }
  }

  // Handover -------------------------------------------------------------
  handover(conversationId: string): Handover {
    const conversation = this.store.conversation(conversationId)
    return {
      fromAgent: conversation.agentId,
      text: buildHandover({
        agentName: this.adapters.get(conversation.agentId)?.name ?? conversation.agentId,
        messages: this.store.messages(conversationId, null, 10_000),
        events: this.store.conversationEvents(conversationId),
        changes: this.store.changes(conversationId)
      })
    }
  }
  switchAgent(conversationId: string, agentId: string, handover: string): Conversation {
    if (this.turns.has(conversationId)) throw new Error('Stop the current task before switching agents')
    const from = this.store.conversation(conversationId)
    const to = this.adapter(agentId)
    this.live.get(conversationId)?.session.close()
    this.live.delete(conversationId)
    const conversation = this.store.updateConversation(conversationId, { agentId, model: null, effort: null }, true)
    this.store.setPendingHandover(conversationId, handover.trim() || null)
    const now = Date.now()
    const message: Message = { id: randomUUID(), conversationId, turnId: null, role: 'handover', agentId, content: handover.trim(), status: 'complete', createdAt: now, attachments: [] }
    this.store.saveMessage(message)
    this.push('message:upsert', message)
    const event: ActivityEvent = {
      id: randomUUID(), projectId: from.projectId, conversationId, turnId: null, agentId, kind: 'switch', status: 'done', startedAt: now, endedAt: now,
      title: `Switched from ${this.adapters.get(from.agentId)?.name ?? from.agentId} to ${to.name}`, detail: { text: handover }
    }
    this.saveEvent(event)
    this.push('conversation:upsert', conversation)
    return conversation
  }

  closeAll(): void {
    for (const { session } of this.live.values()) session.close()
    this.live.clear()
  }
}

export function titleFrom(text: string): string {
  const line = text.trim().split('\n')[0]!.replace(/^[#>*\-\s]+/, '').trim()
  return redact(line.length > 72 ? `${line.slice(0, 71).trimEnd()}…` : line) || 'Conversation'
}
