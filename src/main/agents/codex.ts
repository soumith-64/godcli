import type { ActivityDetail, ActivityKind, AgentModel, ApprovalDecision, PermissionProfile, PlanStep } from '@shared/types'
import { run } from '../services/exec'
import { unwrapShell } from '../services/policy'
import { RpcError, RpcProcess } from './rpc'
import {
  isLimitError, type AdapterContext, type AgentAdapter, type AgentSession, type ApprovalAsk, type Detection, type PromptInput,
  type SessionHost, type SessionOptions, type TurnOutcome
} from './types'

/* The parts of the app-server protocol used here, checked against `codex app-server generate-ts` from 0.180.0. */
type Item =
  | { type: 'agentMessage'; id: string; text: string }
  | { type: 'commandExecution'; id: string; command: string; status: string; aggregatedOutput: string | null; exitCode: number | null }
  | { type: 'fileChange'; id: string; changes: { path: string; diff: string }[]; status: string }
  | { type: 'mcpToolCall'; id: string; server: string; tool: string; status: string; arguments: unknown; error: { message: string } | null }
  | { type: 'webSearch'; id: string; query?: string }
  | { type: 'imageView'; id: string; path: string }
  | { type: 'other'; id: string }
interface TurnError { message: string; additionalDetails: string | null; codexErrorInfo: unknown }
interface Breakdown { totalTokens: number; inputTokens: number; cachedInputTokens: number; outputTokens: number }

const POLICY: Record<PermissionProfile, { sandbox: string; approvalPolicy: string }> = {
  'read-only': { sandbox: 'read-only', approvalPolicy: 'never' },
  // The read-only sandbox makes Codex ask before every write or command that needs more.
  manual: { sandbox: 'read-only', approvalPolicy: 'on-request' },
  automatic: { sandbox: 'workspace-write', approvalPolicy: 'on-request' },
  full: { sandbox: 'workspace-write', approvalPolicy: 'on-request' }
}
const DECISION: Record<ApprovalDecision, string> = { once: 'accept', session: 'acceptForSession', commands: 'accept', reject: 'decline', cancel: 'cancel' }

export function describeItem(item: Item): { kind: ActivityKind; title: string; detail: ActivityDetail } | null {
  switch (item.type) {
    case 'commandExecution':
      return { kind: 'command', title: unwrapShell(item.command), detail: { command: unwrapShell(item.command) } }
    case 'fileChange':
      return { kind: 'edit', title: item.changes.length === 1 ? 'Edit file' : `Edit ${item.changes.length} files`, detail: { files: item.changes.map((c) => c.path), change: { text: item.changes.map((c) => (item.changes.length > 1 ? `${c.path}\n${c.diff}` : c.diff)).join('\n\n'), whole: false } } }
    case 'mcpToolCall':
      return { kind: 'tool', title: `${item.server}: ${item.tool}`, detail: { text: JSON.stringify(item.arguments ?? {}).slice(0, 2000) } }
    case 'webSearch':
      return { kind: 'web', title: `Search the web${item.query ? ` for ${item.query}` : ''}`, detail: item.query ? { text: item.query } : {} }
    case 'imageView':
      return { kind: 'read', title: 'View image', detail: { files: [item.path] } }
    default:
      return null
  }
}

async function connect(ctx: AdapterContext, log: (line: string) => void, cwd?: string): Promise<RpcProcess> {
  const executable = ctx.executable('codex', 'codex')
  if (!executable) throw new Error('Codex is not installed')
  const rpc = new RpcProcess(executable, ['app-server'], { ...(cwd ? { cwd } : {}), env: ctx.env('codex', null), log })
  try {
    await rpc.request('initialize', {
      clientInfo: { name: 'neurodesk_ai', title: 'NeuroDesk AI', version: ctx.version },
      capabilities: { experimentalApi: false, requestAttestation: false }
    }, 30_000)
    rpc.notify('initialized')
    return rpc
  } catch (error) {
    rpc.close()
    throw error
  }
}

async function account(rpc: RpcProcess): Promise<Pick<Detection, 'auth' | 'authDetail'>> {
  const { account: a, requiresOpenaiAuth } = await rpc.request<{ account: { type: string; planType?: string } | null; requiresOpenaiAuth: boolean }>('account/read', { refreshToken: false }, 20_000)
  if (a) return { auth: 'signed-in', authDetail: a.type === 'chatgpt' ? `ChatGPT ${a.planType ?? ''} plan`.replace('  ', ' ') : a.type === 'apiKey' ? 'API key' : a.type }
  return requiresOpenaiAuth ? { auth: 'signed-out', authDetail: null } : { auth: 'signed-in', authDetail: 'Custom model provider' }
}

/** Codex takes extension servers as part of its configuration, for this thread only. */
function mcpConfig(options: SessionOptions): { config?: { mcp_servers: Record<string, unknown> } } {
  if (options.mcp.length === 0) return {}
  return { config: { mcp_servers: Object.fromEntries(options.mcp.map((m) => [m.name, m.url ? { url: m.url, http_headers: m.headers } : { command: m.command, args: m.args, env: m.env }])) } }
}

class CodexSession implements AgentSession {
  providerSessionId: string | null = null
  resumed = false
  private turnId: string | null = null
  private turn: ((outcome: TurnOutcome) => void) | null = null
  private readonly files = new Map<string, string[]>()
  private readonly diffs = new Map<string, string>()
  private lastError = ''
  private wantInterrupt = false

  private constructor(private readonly rpc: RpcProcess, private readonly options: SessionOptions, private readonly host: SessionHost) {
    rpc.onNotification = (method, params) => this.notification(method, params)
    rpc.onRequest = (method, params) => this.request(method, params)
    rpc.onExit = (reason) => {
      this.finish({ status: this.wantInterrupt ? 'cancelled' : 'error', error: this.lastError || reason })
      host.closed()
    }
  }

  static async open(ctx: AdapterContext, options: SessionOptions, host: SessionHost): Promise<CodexSession> {
    const rpc = await connect(ctx, (l) => host.log(l), options.cwd)
    const session = new CodexSession(rpc, options, host)
    const params = { cwd: options.cwd, ...POLICY[options.permission], ...(options.model ? { model: options.model } : {}), ...mcpConfig(options) }
    type Started = { thread: { id: string } }
    try {
      if (options.resumeId) {
        const resumed = await rpc.request<Started>('thread/resume', { threadId: options.resumeId, ...params }, 60_000).catch((error: Error) => {
          host.log(`Could not resume the Codex thread: ${error.message}`)
          return null
        })
        if (resumed) {
          session.providerSessionId = resumed.thread.id
          session.resumed = true
          return session
        }
      }
      session.providerSessionId = (await rpc.request<Started>('thread/start', params, 60_000)).thread.id
      return session
    } catch (error) {
      rpc.close()
      throw error
    }
  }

  async send(prompt: PromptInput): Promise<TurnOutcome> {
    this.lastError = ''
    this.wantInterrupt = false
    this.turnId = null
    const done = new Promise<TurnOutcome>((resolve) => (this.turn = resolve))
    const input = [
      { type: 'text', text: prompt.text, text_elements: [] },
      ...prompt.images.map((i) => ({ type: 'localImage', path: i.path }))
    ]
    try {
      const { turn } = await this.rpc.request<{ turn: { id: string } }>('turn/start', { threadId: this.providerSessionId, input, ...(this.options.effort ? { effort: this.options.effort } : {}) })
      this.turnId ??= turn.id
      if (this.wantInterrupt) await this.interrupt()
    } catch (error) {
      const message = (error as Error).message
      this.finish({ status: 'error', error: message, limit: isLimitError(message) })
    }
    return done
  }

  private finish(outcome: TurnOutcome): void {
    const turn = this.turn
    this.turn = null
    turn?.(outcome)
  }

  private notification(method: string, params: Record<string, unknown>): void {
    if (params.threadId !== undefined && this.providerSessionId && params.threadId !== this.providerSessionId) return
    this.host.emit({ type: 'alive' })
    switch (method) {
      case 'turn/started':
        this.turnId = (params.turn as { id: string }).id
        break
      case 'item/agentMessage/delta':
        this.host.emit({ type: 'text', text: params.delta as string })
        break
      case 'item/started': {
        const item = params.item as Item
        if (item.type === 'fileChange') {
          this.files.set(item.id, item.changes.map((c) => c.path))
          this.diffs.set(item.id, item.changes.map((c) => `${c.path}\n${c.diff}`).join('\n\n'))
        }
        const described = describeItem(item)
        if (described) this.host.emit({ type: 'tool-start', callId: item.id, ...described })
        break
      }
      case 'item/commandExecution/outputDelta':
        this.host.emit({ type: 'tool-output', callId: params.itemId as string, text: params.delta as string })
        break
      case 'item/completed': {
        const item = params.item as Item
        if (item.type === 'agentMessage') this.host.emit({ type: 'text', text: '\n\n' })
        const described = describeItem(item)
        if (!described) break
        const status = 'status' in item ? item.status : 'completed'
        const detail: ActivityDetail =
          item.type === 'commandExecution' ? { output: (item.aggregatedOutput ?? '').slice(0, 60_000), exitCode: item.exitCode }
          : item.type === 'mcpToolCall' && item.error ? { output: item.error.message }
          : described.detail
        this.host.emit({ type: 'tool-end', callId: item.id, ok: status === 'completed' && !(item.type === 'commandExecution' && item.exitCode), detail })
        break
      }
      case 'turn/plan/updated':
        this.host.emit({
          type: 'plan',
          steps: (params.plan as { step: string; status: string }[]).map((p): PlanStep => ({ text: p.step, status: p.status === 'completed' ? 'done' : p.status === 'inProgress' ? 'running' : 'pending' }))
        })
        break
      case 'thread/tokenUsage/updated': {
        const { last, modelContextWindow } = params.tokenUsage as { last: Breakdown; modelContextWindow: number | null }
        this.host.emit({
          type: 'usage',
          usage: {
            inputTokens: last.inputTokens, outputTokens: last.outputTokens, cachedTokens: last.cachedInputTokens, contextUsed: last.totalTokens,
            ...(modelContextWindow ? { contextWindow: modelContextWindow } : {})
          }
        })
        break
      }
      case 'error': {
        const { error, willRetry } = params as unknown as { error: TurnError; willRetry: boolean }
        if (willRetry) this.host.log(`Codex is trying again: ${error.message}`)
        else this.lastError = error.message
        break
      }
      case 'warning':
      case 'configWarning':
        this.host.log(String(params.message ?? params.summary ?? ''))
        break
      case 'turn/completed': {
        const { status, error } = params.turn as { status: string; error: TurnError | null }
        if (status === 'completed') this.finish({ status: 'complete' })
        else if (status === 'interrupted') this.finish({ status: 'cancelled' })
        else {
          const text = error?.message || this.lastError || 'Codex could not finish this turn'
          this.finish({ status: 'error', error: text, limit: isLimitError(`${text} ${JSON.stringify(error?.codexErrorInfo ?? '')}`) })
        }
        break
      }
    }
  }

  private async request(method: string, params: Record<string, unknown>): Promise<unknown> {
    const reason = typeof params.reason === 'string' ? { reason: params.reason } : {}
    let ask: ApprovalAsk
    if (method === 'item/commandExecution/requestApproval') {
      const command = unwrapShell((params.command as string | null) ?? '')
      ask = command
        ? { kind: 'command', command, title: 'Run a command', detail: command, ...reason }
        : { kind: 'network', title: 'Use the network', detail: JSON.stringify(params.networkApprovalContext ?? {}), ...reason }
    } else if (method === 'item/fileChange/requestApproval') {
      const id = params.itemId as string
      const paths = [...(this.files.get(id) ?? []), ...(params.grantRoot ? [params.grantRoot as string] : [])]
      ask = { kind: 'edit', paths, title: paths.length === 1 ? `Edit ${paths[0]}` : `Edit ${paths.length} files`, detail: this.diffs.get(id) ?? '', ...reason }
    } else if (method === 'mcpServer/elicitation/request') {
      const schema = params.requestedSchema as { properties?: object } | undefined
      // Codex asks permission for an extension's tool this way. A server's own form needs answers there is no place to type.
      const isApproval = params.mode !== 'url' && Object.keys(schema?.properties ?? {}).length === 0
      if (!isApproval) return { action: 'decline', content: null, _meta: null }
      const decision = await this.host.approve({ kind: 'tool', title: `Use ${String(params.serverName)}: ${String(params.message ?? '').slice(0, 200)}`, detail: String(params.message ?? '') })
      return { action: decision === 'cancel' ? 'cancel' : decision === 'reject' ? 'decline' : 'accept', content: null, _meta: null }
    } else {
      // Anything newer or broader is declined rather than guessed at.
      throw new RpcError(`NeuroDesk AI does not support ${method}`, -32601)
    }
    return { decision: DECISION[await this.host.approve(ask)] }
  }

  async interrupt(): Promise<void> {
    if (!this.turn) return
    this.wantInterrupt = true
    if (this.turnId) await this.rpc.request('turn/interrupt', { threadId: this.providerSessionId, turnId: this.turnId }, 15_000)
  }
  close(): void {
    this.rpc.close()
  }
}

export function codexAdapter(ctx: AdapterContext): AgentAdapter {
  return {
    id: 'codex',
    name: 'Codex',
    provider: 'OpenAI',
    theme: 'codex',
    setup: 'program',
    description: 'Runs the Codex you have installed, through the Codex app server.',
    capabilities: { models: true, resume: true, images: true, approvals: true, effort: true, usage: true },
    free: 'May work with a free ChatGPT account. OpenAI includes a little Codex use with one, but promises it only in its own desktop app, so it can refuse here.',
    installHelp: { command: process.platform === 'win32' ? 'irm https://chatgpt.com/codex/install.ps1 | iex' : 'curl -fsSL https://chatgpt.com/codex/install.sh | sh', url: 'https://developers.openai.com/codex/cli' },
    loginCommand: 'codex login',
    apiKeyEnv: null,
    notice: 'Sign in with your ChatGPT account, in your browser. No API key is needed. Codex keeps the login itself.',
    async detect() {
      const executable = ctx.executable('codex', 'codex')
      if (!executable) return { installed: false, version: null, executable: null, auth: 'unknown', authDetail: null }
      const [version, login] = await Promise.all([run(executable, ['--version']), run(executable, ['login', 'status'], { env: ctx.env('codex', null) })])
      if (version.code !== 0) return { installed: true, version: null, executable, auth: 'unknown', authDetail: null, error: version.stderr.trim().slice(0, 300) || 'Codex did not start' }
      const method = `${login.stdout}${login.stderr}`.match(/logged in using ([^\n]+)/i)?.[1]
      return {
        installed: true, version: version.stdout.trim().split(' ').at(-1) ?? null, executable,
        auth: login.code === 0 ? 'signed-in' : 'signed-out', authDetail: method ? method.replace(/ - .*/, '') : null
      }
    },
    async probe() {
      const rpc = await connect(ctx, () => {})
      try {
        const auth = await account(rpc)
        type Listed = { id: string; displayName: string; description: string; hidden: boolean; supportedReasoningEfforts: { reasoningEffort: string }[]; inputModalities: string[] }
        const { data } = await rpc.request<{ data: Listed[] }>('model/list', { limit: 100 }, 30_000)
        const models: AgentModel[] = data.filter((m) => !m.hidden).map((m) => ({
          id: m.id, name: m.displayName, description: m.description, efforts: m.supportedReasoningEfforts.map((e) => e.reasoningEffort), supportsImages: m.inputModalities.includes('image')
        }))
        return { ...auth, models }
      } finally {
        rpc.close()
      }
    },
    open: (options, host) => CodexSession.open(ctx, options, host),
    async login() {
      const rpc = await connect(ctx, () => {})
      const { authUrl } = await rpc.request<{ authUrl: string }>('account/login/start', { type: 'chatgpt' }, 30_000)
      // The app server must stay up to receive the browser's callback.
      rpc.onNotification = (method) => { if (method === 'account/login/completed') rpc.close() }
      setTimeout(() => rpc.close(), 10 * 60_000).unref()
      return authUrl
    }
  }
}
