import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { extname, join, relative, resolve, sep } from 'node:path'
import type {
  ActivityEvent, AgentInfo, ApplyResult, ApprovalDecision, ApprovalRequest, Attachment, Conversation, CopyChange, DiffContent, FileChange, Handover, McpServer, Memory,
  Message, PendingAttachment, PushEvent, PushEvents, Role, RunningProcess, Settings
} from '@shared/types'
import { readyAgents } from '@shared/orchestra'
import { LOCAL_MODELS } from '@shared/local-models'
import { isHiccup, problem, type ProblemKind } from '@shared/problems'
import { CONTINUE_PROMPT } from '@shared/types'
import type { LocalState } from '@shared/types'
import type { Store } from '../db/store'
import type { Checkpoints } from '../services/checkpoints'
import type { Credentials } from '../services/credentials'
import { loadShellEnv, shellEnv, which } from '../services/exec'
import { rankMemories } from '../services/embeddings'
import { similarMemories } from '../services/instructions'
import { log } from '../services/logger'
import { buildHandover, INTRODUCED, memoryBlock, memoryGuide, selectMemories, statedMemory, turnMemory, type Talk } from '../services/memory'
import { evaluate, isInside } from '../services/policy'
import type { ProjectMemory } from '../services/project-memory'
import { redact } from '../services/redact'
import { LocalModels } from '../services/local-models'
import { Servers } from '../services/servers'
import type { Workspaces } from '../services/workspaces'
import { acpAdapter, ANTIGRAVITY, COPILOT, GEMINI, MUSE } from './acp'
import { claudeAdapter } from './claude'
import { codexAdapter } from './codex'
import { directAdapters, ollamaProgram, type Kept } from './direct'
import { McpTools } from './direct/mcp'
import { FreeQuota } from './direct/quota'
import { isBrief, isGreeting, isQuick } from './direct/route'
import type { AdapterContext, AgentAdapter, AgentEvent, AgentSession, ApprovalAsk, McpLaunch, PromptInput, SessionHost, TurnOutcome } from './types'

export type Push = <E extends PushEvent>(event: E, payload: PushEvents[E]) => void

interface Live {
  session: AgentSession
  agentId: string
  /** Settings the provider session was opened with; a change reopens it. */
  signature: string
  /** The role text this session was last given. */
  role: string
  startedAt: number
}
interface Turn {
  id: string
  conversation: Conversation
  root: string
  message: Message
  events: Map<string, ActivityEvent>
  startedAt: number
  saveTimer: NodeJS.Timeout | null
  /** Steps whose latest output is about to be sent to the window. */
  outputTimers: Set<string>
  /** Where the text after the latest step begins: the agent's closing answer. */
  answerFrom: number
  cancelled: boolean
  /** The project as it was before the turn. Every change waits for it. */
  before: Promise<string | null>
  /** When the agent last sent anything, and whether it was stopped for sending nothing. */
  heard: number
  slow: boolean
}
export interface SendOptions {
  /** Set on the message that asks another agent to carry on, so that two stuck agents cannot pass it back and forth. */
  takingOver?: boolean
  /** Takes the place of the conversation's own role. */
  role?: Role
  /** What the shared memory calls this work, when that is not the message itself. */
  about?: string
}
export interface TurnResult {
  status: TurnOutcome['status']
  /** The closing answer, after the last step. */
  answer: string
  error: string | null
}

const ALL_COMMANDS = 'command:every'
const RETRY_PROMPT = 'A technical fault interrupted you. Carry on with the last request from where you stopped, and do not repeat finished work.'
/** How long an agent that failed is not chosen to take over from another. */
const REST = 10 * 60_000
/** A model on this computer may need minutes to load. */
const LOCAL_PATIENCE = 4

export class AgentManager {
  private adapters = new Map<string, AgentAdapter>()
  private info = new Map<string, AgentInfo>()
  private readonly live = new Map<string, Live>()
  private readonly turns = new Map<string, Turn>()
  private readonly approvals = new Map<string, { request: ApprovalRequest; resolve: (d: ApprovalDecision) => void }>()
  private closing = false
  /** Agents that just failed, and until when they are not chosen to take over. */
  private readonly failing = new Map<string, number>()
  private memoryWarned = false
  private readonly resting = new Map<string, number>()
  private readonly googleQuota: FreeQuota
  private readonly keptWires = new Map<string, Kept>()
  private readonly sessionGrants = new Map<string, Set<string>>()
  /** Conversations whose separate copy is being made or applied. */
  private readonly copying = new Set<string>()

  readonly local = new LocalModels(() => ollamaProgram(this.context()), (pulls) => { if (!this.closing) this.push('local:pulls', pulls) }, (model) => void this.modelArrived(model))
  readonly servers = new Servers((conversationId, url) => this.push('preview:url', { conversationId, url }))

  private readonly expected = new Set<string>()

  constructor(
    private readonly store: Store,
    private readonly memory: ProjectMemory,
    private readonly checkpoints: Checkpoints,
    private readonly credentials: Credentials,
    private readonly workspaces: Workspaces,
    private readonly attachmentDir: string,
    private readonly version: string,
    private readonly push: Push
  ) {
    this.googleQuota = new FreeQuota('gemini-api', store, () => store.settings().freeLimit, (text) => push('notice', { level: 'warn', text }))
    this.loadAdapters()
  }

  // Registry -------------------------------------------------------------
  private context(): AdapterContext {
    return {
      version: this.version,
      key: (id) => this.credentials.get(id),
      hasKey: (id) => this.credentials.has(id),
      models: (id) => this.info.get(id)?.models ?? [],
      quota: (id) => (id === 'gemini-api' ? this.googleQuota : null),
      resting: this.resting,
      startOllama: (executable) => this.local.start(executable),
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
    const list = [claudeAdapter(ctx), codexAdapter(ctx), ...directAdapters(ctx, this.keptWires, this.store.settings().customProviders), acpAdapter(ctx, GEMINI), acpAdapter(ctx, ANTIGRAVITY), acpAdapter(ctx, COPILOT), acpAdapter(ctx, MUSE)]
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
        installHelp: a.installHelp, loginCommand: a.loginCommand, apiKeyEnv: a.apiKeyEnv, notice: a.notice, free: a.free ?? null, custom: /^(custom|key):/.test(a.id),
        installed: known?.installed ?? false, version: known?.version ?? null, executable: known?.executable ?? null, auth: known?.auth ?? 'unknown',
        authDetail: known?.authDetail ?? null, connected: known?.connected ?? false, models: known?.models ?? [], error: known?.error ?? null,
        freeUse: a.id === 'gemini-api' ? this.googleQuota.list((model) => known?.models.find((m) => m.id === model)?.name ?? model) : [],
        hasApiKey: a.apiKeyEnv !== null && this.credentials.has(a.id),
        activeSessions: [...this.live.values()].filter((l) => l.agentId === a.id).length
      }
    })
  }
  /** Programs can end after the app has begun to close, when the database is no longer there to read. */
  private announce(): void {
    if (!this.closing) this.push('agents:updated', this.list())
  }
  private patchInfo(id: string, patch: Partial<AgentInfo>): void {
    const current = this.list().find((a) => a.id === id)
    if (!current) return
    this.info.set(id, { ...current, ...patch })
    this.announce()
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
  /**
   * Connects everything that is ready: saved keys, local models, and installed agents that are signed in. Keys go
   * first and together, so that the first message does not wait. Programs follow one at a time, because each one
   * keeps the computer busy as it starts.
   */
  async connectAll(): Promise<void> {
    const { disconnected } = this.store.settings()
    const ready = this.list().filter((a) => a.installed && !a.connected && !a.error && a.auth !== 'signed-out' && !disconnected.includes(a.id))
    const heavy = ready.filter((a) => a.setup === 'program' && a.id !== 'ollama')
    const light = Promise.all(ready.filter((a) => !heavy.includes(a)).map((a) => this.connect(a.id, true)))
    // Programs without a saved key do not wait for the system to unlock the others.
    await Promise.race([light, new Promise((r) => setTimeout(r, 1500))])
    heavy.sort((a, b) => Number(a.hasApiKey) - Number(b.hasApiKey))
    for (const a of heavy) {
      if (this.closing) return
      if (!this.info.get(a.id)?.connected) await this.connect(a.id, true)
    }
    await light
  }
  /** Waits for the person to finish installing an agent or signing in, for up to ten minutes, and connects it. */
  expect(id: string): void {
    if (this.expected.has(id)) return
    this.expected.add(id)
    void (async () => {
      const until = Date.now() + 10 * 60_000
      let mustStart = false
      while (Date.now() < until && !this.closing && !this.info.get(id)?.connected) {
        // Some agents only show whether they are signed in by being started, which is done less often.
        const known = this.info.get(id)
        await new Promise((r) => setTimeout(r, known?.installed && (mustStart || known.auth === 'unknown') ? 15_000 : 4_000))
        const adapter = this.adapters.get(id)
        if (!adapter || this.closing) return
        // An installer may have put the program in a folder that was not searched before.
        if (!known?.installed) await loadShellEnv()
        const found = await adapter.detect().catch(() => null)
        if (!found) continue
        const before = this.info.get(id)
        mustStart = found.installed && found.auth === 'unknown'
        // What starting it has shown stays on the page until the next start shows something else.
        if (before?.installed !== found.installed || (before.auth !== found.auth && !mustStart)) this.patchInfo(id, { ...found, error: found.error ?? null })
        if (!found.installed || found.auth === 'signed-out') continue
        await this.connect(id, true)
        // It is signed in, so trying again would only fail the same way. The Agents page shows why.
        if (found.auth === 'signed-in') break
      }
      const now = this.info.get(id)
      if (now?.connected && !this.closing) this.push('notice', { level: 'info', text: `${now.name} is connected.` })
    })().catch((error: Error) => log.error(id, error)).finally(() => this.expected.delete(id))
  }
  /** Connects a model as soon as its download ends, and makes it the default when there is nothing else to use. */
  private async modelArrived(model: string | null): Promise<void> {
    if (this.closing) return
    const found = await this.adapter('ollama').detect().catch(() => null)
    if (found) this.patchInfo('ollama', { ...found, error: found.error ?? null })
    await this.connect('ollama')
    const ollama = this.info.get('ollama')
    if (!model || this.closing) return
    const name = LOCAL_MODELS.find((m) => m.id === model)?.name ?? model
    if (!ollama?.connected) return
    if (!ollama.models.some((m) => m.id.replace(/:latest$/, '') === model.replace(/:latest$/, ''))) {
      this.push('notice', { level: 'warn', text: `${name} is downloaded, but it cannot use tools, so it cannot work on files.` })
      return
    }
    const now = this.info.get(this.store.settings().defaultAgent)
    const first = !now?.installed || now.auth === 'signed-out'
    if (first) this.push('settings:changed', this.store.setSettings({ defaultAgent: 'ollama' }))
    this.push('notice', { level: 'success', text: `${name} is ready and connected.${first ? ' New conversations use it.' : ' Choose Ollama below the message box to use it.'}` })
  }
  localState(): Promise<LocalState> {
    return this.local.state(ollamaProgram(this.context()))
  }
  async connect(id: string, byItself = false): Promise<AgentInfo[]> {
    const adapter = this.adapter(id)
    if (!byItself) this.keepAway(id, false)
    try {
      await this.credentials.unlock([id])
      const probe = await adapter.probe()
      this.patchInfo(id, { ...probe, installed: true, connected: probe.auth !== 'signed-out', error: null })
      log.info(id, probe.auth === 'signed-out' ? 'Signed out' : `Connected, ${probe.models?.length ?? 0} models reported`)
    } catch (error) {
      log.error(id, error)
      this.patchInfo(id, { connected: false, error: problem(redact((error as Error).message), adapter.name).text })
    }
    return this.list()
  }
  private keepAway(id: string, away: boolean): void {
    const { disconnected } = this.store.settings()
    if (disconnected.includes(id) !== away) this.store.setSettings({ disconnected: away ? [...disconnected, id] : disconnected.filter((x) => x !== id) })
  }
  disconnect(id: string): AgentInfo[] {
    this.keepAway(id, true)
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
    const secrets = new Set(this.store.settings().mcpServers.flatMap((s) => s.secrets.map((name) => secretName(s.id, name))))
    for (const name of this.credentials.names()) {
      if ((name.startsWith('key:') && !kept.has(name)) || (name.startsWith('mcp:') && !secrets.has(name))) this.credentials.set(name, null)
    }
  }
  async setApiKey(id: string, key: string | null): Promise<AgentInfo[]> {
    const adapter = this.adapter(id)
    if (!adapter.apiKeyEnv) throw new Error('This agent does not take an API key here')
    if (key !== this.credentials.get(id)) this.store.clearRequests(id)
    this.credentials.set(id, key)
    this.disconnect(id)
    if (adapter.setup === 'key') {
      this.patchInfo(id, { ...(await adapter.detect()), auth: 'unknown', authDetail: null, models: [], error: null })
      // Listing the models shows at once whether the key works, and uses no tokens.
      if (key) await this.connect(id)
    }
    return this.list()
  }

  // Extensions -----------------------------------------------------------
  /** Which secret values are saved, by name only. */
  mcpSecrets(): string[] {
    return this.credentials.names().filter((n) => n.startsWith('mcp:'))
  }
  setMcpSecret(serverId: string, name: string, value: string | null): string[] {
    const server = this.store.settings().mcpServers.find((s) => s.id === serverId)
    if (!server?.secrets.includes(name)) throw new Error('Save the extension first')
    this.credentials.set(secretName(serverId, name), value)
    return this.mcpSecrets()
  }
  private async launch(server: McpServer): Promise<McpLaunch> {
    await this.credentials.unlock(server.secrets.map((name) => secretName(server.id, name)))
    const values = Object.fromEntries(server.secrets.map((name) => [name, this.credentials.get(secretName(server.id, name))]).filter((e): e is [string, string] => e[1] !== null))
    return { name: server.name, command: server.url ? '' : (which(server.command) ?? server.command), args: server.args, url: server.url, env: server.url ? {} : values, headers: server.url ? values : {} }
  }
  /** Starts the extension for a moment and asks what tools it has. */
  async testMcp(serverId: string): Promise<string[]> {
    const server = this.store.settings().mcpServers.find((s) => s.id === serverId)
    if (!server) throw new Error('Save the extension first')
    let problem = ''
    const tools = await McpTools.connect([await this.launch(server)], homedir(), shellEnv(), (line) => (problem = redact(line)))
    tools.close()
    if (problem) throw new Error(problem)
    return tools.specs.map((t) => t.name.replace(/^mcp__(.+?)__/, ''))
  }

  // Processes ------------------------------------------------------------
  processes(): RunningProcess[] {
    return [...this.servers.list(), ...[...this.live].map(([conversationId, live]): RunningProcess => ({
      id: conversationId, kind: 'agent', title: this.store.conversation(conversationId).title, agentId: live.agentId, conversationId,
      busy: this.turns.has(conversationId), startedAt: live.startedAt
    }))]
  }
  /** Ends an agent's session. The conversation stays, and the next message starts a new session. */
  async endSession(conversationId: string): Promise<void> {
    await this.interrupt(conversationId)
    this.live.get(conversationId)?.session.close()
    this.live.delete(conversationId)
    this.announce()
  }

  // Turns ----------------------------------------------------------------
  running(): string[] {
    return [...this.turns.keys()]
  }

  async send(conversationId: string, text: string, pending: PendingAttachment[], options: SendOptions = {}): Promise<TurnResult> {
    if (this.turns.has(conversationId)) throw new Error('The agent is still working on the previous message')
    if (this.copying.has(conversationId)) throw new Error('The separate copy is still being prepared')
    let conversation = this.store.conversation(conversationId)
    const project = this.store.projects().find((p) => p.id === conversation.projectId)
    if (!project || !existsSync(project.path)) throw new Error('The project folder is missing')
    const adapter = this.adapter(conversation.agentId)
    const settings = this.store.settings()
    const root = conversation.workspace ?? project.path
    if (!existsSync(root)) throw new Error('The separate copy this conversation works in is missing. Start a new conversation.')
    const role = options.role ?? settings.roles.find((r) => r.id === conversation.role) ?? null

    const turnId = randomUUID()
    const now = Date.now()
    const turn: Turn = {
      id: turnId, conversation: underRole(conversation, role), root, events: new Map(), startedAt: now, saveTimer: null, answerFrom: 0, cancelled: false, outputTimers: new Set(), before: Promise.resolve(null), heard: now, slow: false,
      message: { id: randomUUID(), conversationId, turnId, role: 'assistant', agentId: adapter.id, content: '', status: 'streaming', createdAt: now + 1, attachments: [] }
    }
    // Reserved before the first await so a second click cannot start a second turn.
    this.turns.set(conversationId, turn)
    this.push('turn:state', { conversationId, running: true, startedAt: now })
    let outcome: TurnOutcome = { status: 'error', error: 'The turn did not finish' }
    let memoryIds: string[] = []
    let next: AgentInfo | null = null
    try {
      const { attachments, images, documents } = await this.storeAttachments(pending)
      const user: Message = { id: randomUUID(), conversationId, turnId, role: 'user', agentId: adapter.id, content: text, status: 'complete', createdAt: now, attachments }
      this.store.saveMessage(user)
      this.push('message:upsert', user)
      conversation = this.store.updateConversation(conversationId, { draft: '', ...(conversation.title === 'New conversation' ? { title: titleFrom(text) } : {}) }, true)
      turn.conversation = underRole(conversation, role)
      this.push('conversation:upsert', conversation)
      this.event(turn, { kind: 'prompt', title: titleFrom(text), status: 'done', endedAt: now, detail: { text: text.slice(0, 4000) } })
      this.store.saveMessage(turn.message)
      this.push('message:upsert', turn.message)

      if (settings.checkpoints) turn.before = this.snapshot(turn)
      // An agent with its own tools could change a file at once. Otherwise the message need not wait.
      if (!adapter.runsOwnTools) await turn.before
      const session = await this.ensureSession(turn.conversation, root, adapter, settings)
      if (turn.cancelled) outcome = { status: 'cancelled' }
      else {
        const known = this.store.session(conversationId, adapter.id)
        const greeting = isGreeting(text)
        const { memories, guide } = greeting || settings.memoryBlockedAgents.includes(adapter.id) ? { memories: [], guide: '' } : await this.recall(turn, text, known?.sentMemories ?? [], settings)
        memoryIds = [...memories.map((m) => m.id), ...(guide ? [INTRODUCED] : [])]
        const shared = memoryBlock(memories, guide)
        const summary = guide.split('\n').filter((l) => l.startsWith('- ')).map((l) => l.slice(2))
        if (memories.length > 0 || summary.length > 0) {
          const what = [memories.length > 0 && `${memories.length} ${memories.length === 1 ? 'memory' : 'memories'}`, summary.length > 0 && 'a summary of earlier work'].filter(Boolean).join(' and ')
          this.event(turn, {
            kind: 'memory', title: `Shared ${what} with ${adapter.name}, about ${Math.max(10, Math.round(shared.length / 40) * 10)} tokens`, status: 'done', endedAt: Date.now(),
            detail: { text: [...memories.map((m) => m.title), ...summary].join('\n'), ...(memories.length > 0 ? { notes: memories.map((m) => ({ title: m.title, from: m.agentId })) } : {}) }
          })
        }
        const handover = this.store.pendingHandover(conversationId)
        const live = this.live.get(conversationId)
        const roleText = role ? `Your role in this conversation is ${role.name}. ${role.instructions}` : ''
        const roleNote = !live || live.role === roleText ? '' : roleText || 'The role you were given earlier no longer applies.'
        const prompt = [roleNote, handover, shared, text, ...documents].filter(Boolean).join('\n\n')
        if (live) live.role = roleText
        const plain = !role && !handover && images.length === 0 && documents.length === 0
        outcome = await this.ask(turn, session, adapter, root, settings, { text: prompt, images, quick: plain && isQuick(text), brief: plain && isBrief(text), greeting: plain && greeting })
        const used = this.live.get(conversationId)?.session ?? session
        if (used.providerSessionId && outcome.status !== 'error') {
          this.store.saveSession(conversationId, adapter.id, used.providerSessionId, [...(known?.sentMemories ?? []), ...memoryIds])
          if (handover) this.store.setPendingHandover(conversationId, null)
        }
        if (outcome.status === 'complete') this.patchInfo(adapter.id, { connected: true, auth: 'signed-in', error: null })
      }
    } catch (error) {
      outcome = turn.cancelled ? { status: 'cancelled' } : { status: 'error', error: (error as Error).message }
    } finally {
      next = turn.cancelled || options.takingOver ? null : this.stand(adapter, outcome, settings)
      await this.finishTurn(turn, adapter, options.about ?? text, outcome, await turn.before, settings, next)
    }
    if (!next) return { status: outcome.status, answer: turn.message.content.slice(turn.answerFrom).trim(), error: outcome.status === 'error' ? problem(outcome.error ?? '', adapter.name).text : null }
    const local = next.id === 'ollama' ? 'It runs on this computer.' : `Your request and a summary of the work go to ${next.provider}.`
    this.push('notice', { level: 'info', text: `${adapter.name} ${whyNot(outcome)}, so ${next.name} is carrying on. ${local} You can turn this off in Settings, under Agents.` })
    this.switchAgent(conversationId, next.id, this.handover(conversationId).text)
    return this.send(conversationId, CONTINUE_PROMPT, [], { ...options, takingOver: true })
  }

  /** Asks the agent, and once more when a passing fault got in the way. Nobody has to see a fault that a second try mends. */
  private async ask(turn: Turn, session: AgentSession, adapter: AgentAdapter, root: string, settings: Settings, input: PromptInput): Promise<TurnOutcome> {
    const { id } = turn.conversation
    const attempt = async (on: AgentSession, prompt: PromptInput): Promise<TurnOutcome> => {
      const stop = this.watch(turn, on, adapter, settings)
      try {
        return await on.send(prompt)
      } catch (error) {
        return { status: 'error', error: (error as Error).message }
      } finally {
        stop()
      }
    }
    const stuck = (outcome: TurnOutcome): TurnOutcome => (turn.slow ? { status: 'error', error: `${adapter.name} sent nothing for ${settings.slowAfter * (adapter.id === 'ollama' ? LOCAL_PATIENCE : 1)} seconds, so it was stopped. Send your message again, or use another agent.`, slow: true } : outcome)
    const first = stuck(await attempt(session, input))
    if (first.status !== 'error' || first.slow || first.limit || first.busy || turn.cancelled || !isHiccup(problem(first.error ?? '', adapter.name).kind)) return first
    log.info(adapter.id, `Trying once more after: ${redact(first.error ?? '')}`)
    this.push('turn:waiting', { conversationId: id, text: 'Trying again' })
    const begun = turn.message.content !== '' || [...turn.events.values()].some((e) => !['prompt', 'memory'].includes(e.kind))
    await new Promise((r) => setTimeout(r, 700))
    if (turn.cancelled) return { status: 'cancelled' }
    // The same session still knows the request, so a short reminder is enough.
    const kept = this.live.get(id)?.session
    const light = { ...input, images: [], quick: false, brief: false, greeting: false }
    if (kept) return stuck(await attempt(kept, { ...light, text: RETRY_PROMPT }))
    try {
      const fresh = await this.ensureSession(turn.conversation, root, adapter, settings)
      return stuck(await attempt(fresh, begun ? { ...light, text: [this.handover(id).text, RETRY_PROMPT].filter(Boolean).join('\n\n') } : input))
    } catch (error) {
      return { status: 'error', error: (error as Error).message }
    }
  }
  /** Stops an agent that sends nothing for too long. A running step or a question to the person is not silence. */
  private watch(turn: Turn, session: AgentSession, adapter: AgentAdapter, settings: Settings): () => void {
    turn.heard = Date.now()
    const { id } = turn.conversation
    const limit = settings.slowAfter * 1000 * (adapter.id === 'ollama' ? LOCAL_PATIENCE : 1)
    const timer = setInterval(() => {
      if ([...turn.events.values()].some((e) => e.status === 'running' || e.status === 'waiting')) turn.heard = Date.now()
      const silent = Date.now() - turn.heard
      if (silent < limit || turn.cancelled || turn.slow) return
      // Without another agent to turn to, waiting is better than giving up.
      if (!settings.switchWhenSlow || !this.other(adapter.id, settings)) {
        this.push('turn:waiting', { conversationId: id, text: `Nothing from ${adapter.name} for ${Math.round(silent / 1000)} s` })
        return
      }
      turn.slow = true
      log.info(adapter.id, `Stopped after ${silent} ms without a sign of life`)
      const end = (): void => {
        session.close()
        if (this.live.get(id)?.session === session) this.live.delete(id)
      }
      const force = setTimeout(end, 4000)
      void session.interrupt().catch(end).finally(() => clearTimeout(force))
    }, Math.min(2000, limit / 4))
    return () => clearInterval(timer)
  }
  /** The agent that would take over from this one, if the person allows it and one is ready. */
  private other(from: string, settings: Settings): AgentInfo | null {
    const choice = settings.limitFallback
    if (!choice) return null
    const rested = (a: AgentInfo): boolean => (this.failing.get(a.id) ?? 0) < Date.now()
    if (choice !== 'auto') return this.list().find((a) => a.id === choice && a.id !== from && a.installed && a.auth !== 'signed-out') ?? null
    return readyAgents(this.list()).find((a) => a.id !== from && a.connected && rested(a)) ?? null
  }
  private stand(from: AgentAdapter, outcome: TurnOutcome, settings: Settings): AgentInfo | null {
    if (outcome.status !== 'error') {
      this.failing.delete(from.id)
      return null
    }
    this.failing.set(from.id, Date.now() + REST)
    const { kind } = problem(outcome.error ?? '', from.name)
    return outcome.limit || outcome.busy || outcome.slow || kind === 'account' || isHiccup(kind) ? this.other(from.id, settings) : null
  }

  private async finishTurn(turn: Turn, adapter: AgentAdapter, prompt: string, outcome: TurnOutcome, before: string | null, settings: Settings, next: AgentInfo | null): Promise<void> {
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
        this.event(turn, { kind: 'error', title: outcome.freeLimitOver ? 'Today\'s free limit is over' : outcome.limit ? `${adapter.name} reached a usage limit` : outcome.slow ? `${adapter.name} took too long` : outcome.busy ? `${adapter.name} is too busy` : `${adapter.name} stopped with an error`, status: 'failed', endedAt: now, detail: { ...found(error, adapter.name), output: error, ...(outcome.freeLimitOver ? { freeLimitOver: true } : {}), ...(next ? { handedTo: next.name } : {}) } })
      }
      const answer = turn.message.content.slice(turn.answerFrom).trim()
      turn.message = { ...turn.message, content: turn.message.content.trim(), status: outcome.status }
      this.store.saveMessage(turn.message)
      this.push('message:upsert', turn.message)

      const untouched = adapter.runsOwnTools && ![...turn.events.values()].some((e) => ['edit', 'command', 'tool'].includes(e.kind))
      const changes = before && !untouched ? await this.recordChanges(turn, before) : []
      // Work in a separate copy is only remembered once it reaches the project.
      if (settings.automaticMemory) {
        try {
          const events = [...turn.events.values()]
          if (outcome.status === 'complete' && !turn.conversation.workspace) this.remember(turn, prompt === CONTINUE_PROMPT ? turn.conversation.title : prompt, answer, changes)
          const ask = this.store.messages(conversationId, null, 1000).find((m) => m.turnId === turn.id && m.role === 'user')
          this.memory.record(turn.conversation, { at: turn.startedAt, agent: adapter.name, ask, answer: turn.message, events, changes })
        } catch (error) {
          this.memoryProblem(error)
        }
      }
    } catch (error) {
      // The conversation may have been deleted while the agent was finishing.
      log.error('turn', error)
    } finally {
      this.turns.delete(conversationId)
      this.push('turn:state', { conversationId, running: false, startedAt: null })
      this.announce()
    }
  }

  /** The memories that bear on a message, and once in each session where to find the rest. A problem with the files never stops a message. */
  private async recall(turn: Turn, text: string, sent: string[], settings: Settings): Promise<{ memories: Memory[]; guide: string }> {
    const { id, projectId, workspace } = turn.conversation
    try {
      // The agent already has this conversation, or a handover from it.
      const elsewhere = (m: Memory): boolean => m.conversationId !== id
      const memories = selectMemories((await rankMemories(this.store, this.memory, projectId, text, settings.embeddingModel)).filter(elsewhere), sent, settings.memoryBudget)
      // A separate copy of the project does not hold the files.
      if (workspace || sent.includes(INTRODUCED)) return { memories, guide: '' }
      const chosen = new Set([...sent, ...memories.map((m) => m.id)])
      const all = this.memory.shareable(projectId).filter(elsewhere)
      return { memories, guide: all.length > 0 || this.memory.hasHistory(projectId, id) ? memoryGuide(all.filter((m) => !chosen.has(m.id)), (agent) => this.adapters.get(agent)?.name ?? agent, settings.automaticMemory ? this.talks(projectId, id) : []) : '' }
    } catch (error) {
      this.memoryProblem(error)
      return { memories: [], guide: '' }
    }
  }
  /** The latest other conversations that left no note, because nothing was changed in them. */
  private talks(projectId: string, except: string): Talk[] {
    // One with a note is covered by it, or was archived or made private by the person.
    const noted = new Set(this.memory.list(projectId, '', true).map((m) => m.conversationId))
    return this.store.conversations(projectId).filter((c) => c.id !== except && !noted.has(c.id) && !isGreeting(c.title)).toSorted((a, b) => b.updatedAt - a.updatedAt).slice(0, 5).flatMap((c) => {
      const answer = this.store.messages(c.id, null, 20).findLast((m) => m.role === 'assistant' && m.status === 'complete' && m.content)
      return answer ? [{ at: c.updatedAt, agent: this.adapters.get(answer.agentId ?? c.agentId)?.name ?? c.agentId, title: c.title, answer: answer.content }] : []
    })
  }
  private memoryProblem(error: unknown): void {
    log.error('memory', error)
    if (!this.memoryWarned) this.push('notice', { level: 'warn', text: `Shared memory could not be read or saved in the project folder. ${redact((error as Error).message)}` })
    this.memoryWarned = true
  }
  /** Shared memory needs no setting up: opening a project is enough. */
  adoptProject(projectId: string): void {
    if (!this.store.settings().automaticMemory) return
    try {
      this.memory.adopt(projectId, (id) => this.adapters.get(id)?.name ?? id)
    } catch (error) {
      this.memoryProblem(error)
    }
  }

  private remember(turn: Turn, prompt: string, answer: string, changes: Pick<FileChange, 'path' | 'kind'>[]): void {
    for (const memory of [statedMemory(prompt), turnMemory(prompt, answer, changes, [...turn.events.values()])]) {
      if (!memory) continue
      const { projectId, id, agentId } = turn.conversation
      const stated = memory.category === 'preferences'
      const source = stated ? 'user' : 'automatic'
      // Doing much the same thing again refreshes the note instead of adding another.
      const [same] = similarMemories(this.memory.list(projectId).filter((m) => m.source === source && m.category === memory.category), memory, 0.8)
      if (same) this.memory.update(projectId, same.id, memory)
      else this.memory.create(projectId, memory, source, agentId, id)
      this.event(turn, { kind: 'memory', title: `${same ? 'Updated' : 'Remembered'} ${stated ? 'your rule' : 'this task'}: ${memory.title}`, status: 'done', endedAt: Date.now(), detail: { text: memory.content, notes: [{ title: memory.title, from: agentId }] } })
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

  private async ensureSession(conversation: Conversation, cwd: string, adapter: AgentAdapter, settings: Settings): Promise<AgentSession> {
    // Extensions can act on their own, so a read-only conversation gets none.
    await this.credentials.unlock([adapter.id])
    const mcp = conversation.permission === 'read-only' ? [] : await Promise.all(settings.mcpServers.filter((s) => s.enabled).map((s) => this.launch(s)))
    const signature = JSON.stringify([cwd, conversation.model, conversation.effort, conversation.permission, settings.switchWhenBusy, mcp])
    const current = this.live.get(conversation.id)
    if (current && current.agentId === adapter.id && current.signature === signature) return current.session
    if (current) {
      this.live.delete(conversation.id)
      current.session.close()
    }
    const saved = this.store.session(conversation.id, adapter.id)
    let opened: AgentSession | null = null
    const session = await adapter.open(
      { cwd, model: conversation.model, effort: conversation.effort, permission: conversation.permission, switchWhenBusy: settings.switchWhenBusy, resumeId: saved?.providerSessionId ?? null, mcp },
      this.host(conversation.id, adapter, () => {
        if (this.live.get(conversation.id)?.session === opened) this.live.delete(conversation.id)
        this.announce()
      })
    )
    opened = session
    if (saved && !session.resumed) {
      // The provider lost its copy, so it has none of the earlier context, including shared memories.
      this.store.dropSession(conversation.id, adapter.id)
      if (!this.store.pendingHandover(conversation.id)) this.store.setPendingHandover(conversation.id, this.handover(conversation.id).text)
    }
    this.live.set(conversation.id, { session, agentId: adapter.id, signature, role: '', startedAt: Date.now() })
    this.announce()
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
      serve: (command) => {
        const turn = this.turns.get(conversationId)
        if (!turn) throw new Error('The conversation has ended')
        return this.servers.start(conversationId, turn.root, command)
      },
      closed
    }
  }

  private handle(turn: Turn, event: AgentEvent): void {
    const conversationId = turn.conversation.id
    turn.heard = Date.now()
    switch (event.type) {
      case 'text':
        // Paragraph breaks between message blocks are only useful after some text.
        if (!turn.message.content && !event.text.trim()) return
        turn.message.firstWordMs ??= Date.now() - turn.startedAt
        turn.message.content += event.text
        this.push('message:delta', { conversationId, messageId: turn.message.id, text: event.text })
        turn.saveTimer ??= setTimeout(() => {
          turn.saveTimer = null
          this.store.saveMessage(turn.message)
        }, 1000)
        break
      case 'tool-start': {
        const short = (f: string): string => (isInside(turn.root, f) ? relative(turn.root, resolve(turn.root, f)).replaceAll('\\', '/') || '.' : f)
        const files = event.detail.files?.map(short)
        const { change } = event.detail
        // A patch of several files names each one on a line of its own.
        const named = new Map((event.detail.files ?? []).map((f) => [f, short(f)]))
        const shown = change && !change.whole ? { change: { ...change, text: change.text.split('\n').map((l) => named.get(l) ?? l).join('\n') } } : {}
        const existing = turn.events.get(event.callId)
        if (existing) break
        turn.answerFrom = turn.message.content.length
        this.event(turn, { kind: event.kind, title: event.title, status: 'running', endedAt: null, detail: { ...event.detail, ...(files ? { files } : {}), ...shown } }, event.callId)
        break
      }
      case 'tool-output': {
        const e = turn.events.get(event.callId)
        if (!e) break
        e.detail = { ...e.detail, output: ((e.detail.output ?? '') + event.text).slice(-60_000) }
        // A busy command prints hundreds of times a second; the window needs far fewer updates.
        if (turn.outputTimers.has(event.callId)) break
        turn.outputTimers.add(event.callId)
        setTimeout(() => {
          turn.outputTimers.delete(event.callId)
          const now = turn.events.get(event.callId)
          if (now?.status === 'running') this.push('activity:upsert', { ...now, detail: { ...now.detail, output: redact(now.detail.output ?? '') } })
        }, 80)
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
      case 'model':
        turn.message.model = event.name
        this.push('message:upsert', { ...turn.message })
        this.push('turn:waiting', { conversationId, text: event.note ?? `Waiting for ${event.name}` })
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
    if (detail.change) detail.change = { ...detail.change, text: redact(detail.change.text.length > 60_000 ? `${detail.change.text.slice(0, 60_000)}\n[Cut here]` : detail.change.text) }
    const safe = { ...e, title: redact(e.title).slice(0, 300), detail }
    if (turn && key) turn.events.set(key, safe)
    this.store.saveEvent(safe)
    this.push('activity:upsert', safe)
  }

  // Approvals ------------------------------------------------------------
  listApprovals(): ApprovalRequest[] {
    return [...this.approvals.values()].map((a) => a.request)
  }
  private async approve(conversationId: string, agentId: string, ask: ApprovalAsk): Promise<ApprovalDecision> {
    const turn = this.turns.get(conversationId)
    await turn?.before
    if (!turn || turn.cancelled) return 'cancel'
    ask = { ...ask, title: ask.title.replaceAll(turn.root + sep, '') }
    const verdict = evaluate(turn.conversation.permission, ask, turn.root, this.store.settings().permissionRules)
    if (verdict.action === 'allow') return 'once'
    if (verdict.action === 'deny') {
      this.event(turn, { kind: 'approval', title: `Blocked: ${ask.title}`, status: 'failed', endedAt: Date.now(), detail: { text: verdict.reason ?? '' } })
      return 'reject'
    }
    // Session approval covers all edits inside the project, or one exact command; high-risk actions always ask.
    const grant = ask.kind === 'edit' ? 'edit' : `${ask.kind}:${ask.command ?? ask.title}`
    const granted = this.sessionGrants.get(conversationId)
    if (verdict.risk === 'normal' && (granted?.has(grant) || (ask.kind === 'command' && granted?.has(ALL_COMMANDS)))) return 'once'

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
          const decision = (chosen === 'session' || chosen === 'commands') && verdict.risk === 'high' ? 'once' : chosen
          if (decision === 'session' || decision === 'commands') this.sessionGrants.set(conversationId, (this.sessionGrants.get(conversationId) ?? new Set()).add(decision === 'commands' ? ALL_COMMANDS : grant))
          const e = turn.events.get(key)!
          this.saveEvent({ ...e, status: decision === 'reject' || decision === 'cancel' ? 'cancelled' : 'done', endedAt: Date.now() }, turn, key)
          // The provider is told "once" so that every later action still passes through this policy.
          resolve(decision === 'session' || decision === 'commands' ? 'once' : decision)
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
      this.store.saveCheckpoint(turn.id, turn.conversation.projectId, turn.conversation.id, turn.conversation.agentId, tree, turn.conversation.workspace)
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

  // Separate copies ------------------------------------------------------
  /** Gives a conversation its own copy of the project, so it cannot disturb the project or other agents. */
  async isolate(conversationId: string, groupId: string | null = null, tree?: string): Promise<Conversation> {
    const conversation = this.store.conversation(conversationId)
    const project = this.store.projects().find((p) => p.id === conversation.projectId)!
    if (conversation.workspace) return conversation
    if (this.turns.has(conversationId) || this.copying.has(conversationId)) throw new Error('Wait until the agent has finished')
    this.copying.add(conversationId)
    try {
      const base = tree ?? (await this.checkpoints.snapshot(project.id, project.path))
      const folder = this.workspaces.folder(conversationId)
      await this.workspaces.remove(conversationId)
      await this.checkpoints.copyTo(project.id, project.path, base, folder)
      this.live.get(conversationId)?.session.close()
      this.live.delete(conversationId)
      // The provider's session belongs to the project folder, so a new one starts with a written handover.
      if (this.store.session(conversationId, conversation.agentId)) {
        this.store.dropSession(conversationId, conversation.agentId)
        this.store.setPendingHandover(conversationId, this.handover(conversationId).text)
      }
      this.store.setWorkspace(conversationId, folder, base, groupId)
      const updated = this.store.conversation(conversationId)
      this.push('conversation:upsert', updated)
      return updated
    } catch (error) {
      await this.workspaces.remove(conversationId).catch(() => {})
      throw error
    } finally {
      this.copying.delete(conversationId)
    }
  }
  /** Sends one prompt to several agents at once, each in its own copy of the same starting point. */
  async compare(projectId: string, prompt: string, entries: { agentId: string; model: string | null }[]): Promise<Conversation[]> {
    const project = this.store.projects().find((p) => p.id === projectId)
    if (!project || !existsSync(project.path)) throw new Error('The project folder is missing')
    for (const { agentId } of entries) this.adapter(agentId)
    const groupId = randomUUID()
    const tree = await this.checkpoints.snapshot(projectId, project.path)
    const made: Conversation[] = []
    try {
      for (const { agentId, model } of entries) {
        // Asking for approval in several places at once would be tiring, and nothing here can touch the project.
        const { id } = this.store.createConversation(projectId, agentId, 'automatic')
        made.push(this.store.updateConversation(id, { title: titleFrom(prompt), ...(model ? { model } : {}) }))
        made[made.length - 1] = await this.isolate(id, groupId, tree)
      }
    } catch (error) {
      for (const { id } of made) {
        await this.forget(id)
        this.store.deleteConversation(id)
      }
      throw error
    }
    for (const { id } of made) void this.send(id, prompt, []).catch((error: Error) => this.push('notice', { level: 'error', text: redact(error.message) }))
    return made
  }
  private copyOf(conversationId: string): { conversation: Conversation; folder: string; base: string; project: { id: string; path: string } } {
    const conversation = this.store.conversation(conversationId)
    const base = this.store.baseTree(conversationId)
    if (!conversation.workspace || !base) throw new Error('This conversation works in the project itself')
    const project = this.store.projects().find((p) => p.id === conversation.projectId)!
    return { conversation, folder: conversation.workspace, base, project }
  }
  async copyChanges(conversationId: string): Promise<CopyChange[]> {
    const { folder, base, project } = this.copyOf(conversationId)
    return this.checkpoints.compare(project.id, folder, base, await this.checkpoints.snapshot(project.id, folder))
  }
  async copyDiff(conversationId: string, path: string): Promise<DiffContent> {
    const { folder, base, project } = this.copyOf(conversationId)
    const after = await this.checkpoints.snapshot(project.id, folder)
    return this.checkpoints.diff({ turnId: '', projectId: project.id, beforeTree: base, afterTree: after, root: folder }, path)
  }
  /** Brings a separate copy's changes into the project as one step that can be undone. */
  async applyCopy(conversationId: string, skipConflicts: boolean): Promise<ApplyResult> {
    const { conversation, folder, base, project } = this.copyOf(conversationId)
    if (this.turns.has(conversationId) || this.copying.has(conversationId)) throw new Error('Wait until the agent has finished')
    this.copying.add(conversationId)
    try {
      const after = await this.checkpoints.snapshot(project.id, folder)
      const before = await this.checkpoints.snapshot(project.id, project.path)
      const result = await this.checkpoints.apply(project.id, project.path, base, after, skipConflicts)
      if (!result.written) return { ok: false, conflicts: result.conflicts, files: result.files.length }
      const settled = [...result.files, ...result.same]
      if (settled.length) this.store.setWorkspace(conversationId, folder, await this.checkpoints.graft(project.id, folder, base, after, settled), conversation.groupId)
      if (result.files.length === 0) return { ok: true, files: 0 }

      const now = Date.now()
      const turnId = randomUUID()
      this.store.saveCheckpoint(turnId, project.id, conversationId, conversation.agentId, before)
      const current = await this.checkpoints.snapshot(project.id, project.path)
      const applied = new Set(result.files)
      const changes = (await this.checkpoints.compare(project.id, project.path, before, current)).filter((c) => applied.has(c.path))
      this.store.completeCheckpoint(turnId, current, changes)
      this.push('turn:changes', { conversationId, changes: this.store.changes(conversationId) })
      this.push('files:changed', { projectId: project.id, paths: result.files })
      const messages = this.store.messages(conversationId, null, 200)
      const record: Turn = { id: turnId, conversation, root: project.path, events: new Map(), startedAt: now, saveTimer: null, answerFrom: 0, cancelled: false, outputTimers: new Set(), before: Promise.resolve(null), heard: now, slow: false, message: messages.at(-1)! }
      this.event(record, { kind: 'edit', title: `Applied ${changes.length} ${changes.length === 1 ? 'file' : 'files'} from a separate copy`, status: 'done', endedAt: Date.now(), detail: { files: result.files } })
      const ask = messages.findLast((m) => m.role === 'user')
      if (ask && this.store.settings().automaticMemory) {
        try {
          this.remember(record, ask.content, messages.findLast((m) => m.role === 'assistant')?.content ?? '', changes)
        } catch (error) {
          this.memoryProblem(error)
        }
      }
      return { ok: true, files: result.files.length }
    } finally {
      this.copying.delete(conversationId)
    }
  }

  // Attachments ----------------------------------------------------------
  private async storeAttachments(pending: PendingAttachment[]): Promise<{ attachments: Attachment[]; images: { path: string; mime: string; base64: string }[]; documents: string[] }> {
    await mkdir(this.attachmentDir, { recursive: true })
    const attachments: Attachment[] = []
    const images: { path: string; mime: string; base64: string }[] = []
    const documents: string[] = []
    for (const p of pending) {
      const id = randomUUID()
      const data = Buffer.from(p.data, 'base64')
      const path = this.attachmentPath(id, p.name)
      await writeFile(path, data, { mode: 0o600 })
      attachments.push({ id, name: p.name, mime: p.mime, size: data.length })
      if (p.mime === 'text/plain') documents.push(`<attached-document name=${JSON.stringify(p.name)}>\n${data.toString('utf8')}\n</attached-document>`)
      else images.push({ path, mime: p.mime, base64: p.data })
    }
    return { attachments, images, documents }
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
    this.servers.stopFor(conversationId)
    await this.workspaces.remove(conversationId)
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
    // Nothing is handed over in a conversation that has not started.
    if (this.store.messages(conversationId, null, 1).length === 0) {
      this.push('conversation:upsert', conversation)
      return conversation
    }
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
    this.closing = true
    this.servers.stopAll()
    this.local.stop()
    for (const { session } of this.live.values()) session.close()
    this.live.clear()
  }
}

const found = (error: string, who: string): { text: string; problem: ProblemKind } => {
  const { kind, text } = problem(error, who)
  return { text, problem: kind }
}
const whyNot = (o: TurnOutcome): string => (o.limit ? 'reached a usage limit' : o.slow ? 'took too long' : o.busy ? 'is too busy' : 'ran into a problem')
const secretName = (serverId: string, name: string): string => `mcp:${serverId}:${name}`
const underRole = (conversation: Conversation, role: Role | null): Conversation => (role?.readOnly ? { ...conversation, permission: 'read-only' } : conversation)

export function titleFrom(text: string): string {
  const line = text.trim().split('\n')[0]!.replace(/^[#>*\-\s]+/, '').trim()
  return redact(line.length > 72 ? `${line.slice(0, 71).trimEnd()}…` : line) || 'Conversation'
}
