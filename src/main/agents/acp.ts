import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname } from 'node:path'
import type {
  InitializeResponse, NewSessionResponse, PermissionOption, PromptResponse, RequestPermissionRequest, SessionUpdate, ToolCallContent,
  ToolCallLocation, ToolKind
} from '@agentclientprotocol/sdk'
import { isInstallLine } from '@shared/commands'
import type { ActivityDetail, ActivityKind, AgentModel, ApprovalDecision, ThemeId } from '@shared/types'
import { run } from '../services/exec'
import type { ProposedAction } from '../services/policy'
import { RpcError, RpcProcess } from './rpc'
import {
  isLimitError, type AdapterContext, type AgentAdapter, type AgentSession, type Detection, type PromptInput, type SessionHost,
  type SessionOptions, type TurnOutcome
} from './types'

/** Gemini CLI still uses the pre-1.0 model list; current agents expose a config option instead. */
type SessionResponse = Partial<NewSessionResponse> & { models?: { availableModels: { modelId: string; name: string; description?: string | null }[]; currentModelId: string } | null }

export interface AcpLaunch {
  id: string
  name: string
  provider: string
  theme: ThemeId
  description: string
  bin: string
  args: string[]
  installHelp: { command: string; url: string }
  loginCommand: string | null
  apiKeyEnv: string | null
  notice: string | null
}

const KIND: Record<ToolKind, { kind: ActivityKind; action: ProposedAction['kind'] }> = {
  read: { kind: 'read', action: 'read' },
  edit: { kind: 'edit', action: 'edit' },
  delete: { kind: 'edit', action: 'edit' },
  move: { kind: 'edit', action: 'edit' },
  search: { kind: 'search', action: 'read' },
  execute: { kind: 'command', action: 'command' },
  think: { kind: 'tool', action: 'tool' },
  fetch: { kind: 'web', action: 'network' },
  switch_mode: { kind: 'tool', action: 'tool' },
  other: { kind: 'tool', action: 'tool' }
}

function contentText(content: ToolCallContent[] | null | undefined): string {
  return (content ?? []).map((c) => {
    if (c.type === 'content') return c.content.type === 'text' ? c.content.text : ''
    if (c.type === 'diff') return `${c.path}\n${c.oldText ? c.oldText.split('\n').map((l) => `- ${l}`).join('\n') + '\n' : ''}${c.newText.split('\n').map((l) => `+ ${l}`).join('\n')}`
    return ''
  }).filter(Boolean).join('\n').slice(0, 60_000)
}
const filesOf = (locations?: ToolCallLocation[] | null, content?: ToolCallContent[] | null): string[] => [
  ...new Set([...(locations ?? []).map((l) => l.path), ...(content ?? []).flatMap((c) => (c.type === 'diff' ? [c.path] : []))])
]
function commandOf(rawInput: unknown, title: string): string {
  const command = (rawInput as { command?: unknown } | null | undefined)?.command
  return typeof command === 'string' ? command : Array.isArray(command) ? command.join(' ') : title
}

/** Maps a decision to one of the options the agent offered, or null when none of them means the same thing. */
export function chooseOption(options: PermissionOption[], decision: ApprovalDecision): string | null {
  const wanted = { once: ['allow_once'], session: ['allow_always', 'allow_once'], commands: ['allow_once'], reject: ['reject_once', 'reject_always'], cancel: [] }[decision]
  for (const kind of wanted) {
    const found = options.find((o) => o.kind === kind)
    if (found) return found.optionId
  }
  return null
}

export function modelsFrom(session: SessionResponse, images: boolean): { models: AgentModel[]; configId: string | null } {
  const option = session.configOptions?.find((o) => o.category === 'model' && o.type === 'select')
  if (option?.type === 'select') {
    const flat = option.options.flatMap((o) => ('options' in o ? o.options : [o]))
    return { configId: option.id, models: flat.map((o) => ({ id: o.value, name: o.name, supportsImages: images, ...(o.description ? { description: o.description } : {}) })) }
  }
  return { configId: null, models: (session.models?.availableModels ?? []).map((m) => ({ id: m.modelId, name: m.name, supportsImages: images, ...(m.description ? { description: m.description } : {}) })) }
}

const isAuthError = (error: unknown): boolean => error instanceof RpcError && (error.code === -32000 || /auth|api key|sign.?in|log.?in|credential/i.test(error.message))

async function start(ctx: AdapterContext, launch: AcpLaunch, cwd: string, log: (line: string) => void): Promise<{ rpc: RpcProcess; init: InitializeResponse }> {
  if (isInstallLine([launch.bin, ...launch.args])) throw new Error(`The command saved for ${launch.name} installs a program instead of starting one. Remove this agent, run that line in the terminal, then add the agent with the command that starts it.`)
  const executable = ctx.executable(launch.id, launch.bin)
  if (!executable) throw new Error(`${launch.name} is not installed`)
  const rpc = new RpcProcess(executable, launch.args, { cwd, env: ctx.env(launch.id, launch.apiKeyEnv), log })
  try {
    const init = await rpc.request<InitializeResponse>('initialize', {
      protocolVersion: 1,
      clientInfo: { name: 'linkit-ai', title: 'Linkit AI', version: ctx.version },
      clientCapabilities: { fs: { readTextFile: true, writeTextFile: true }, terminal: false }
    }, 60_000)
    if (init.protocolVersion !== 1) throw new Error(`${launch.name} speaks a newer protocol version (${init.protocolVersion}) than this app supports`)
    return { rpc, init }
  } catch (error) {
    rpc.close()
    throw error
  }
}

class AcpSession implements AgentSession {
  providerSessionId: string | null = null
  resumed = false
  private busy = false
  private cancelled = false
  private replaying = false
  private readonly approved = new Set<string>()

  private constructor(private readonly rpc: RpcProcess, private readonly launch: AcpLaunch, private readonly host: SessionHost) {
    rpc.onNotification = (method, params) => {
      if (method === 'session/update' && !this.replaying) this.update(params.update as SessionUpdate)
    }
    rpc.onRequest = (method, params) => this.request(method, params)
    rpc.onExit = () => host.closed()
  }

  static async open(ctx: AdapterContext, launch: AcpLaunch, options: SessionOptions, host: SessionHost): Promise<AcpSession> {
    const { rpc, init } = await start(ctx, launch, options.cwd, (l) => host.log(l))
    const session = new AcpSession(rpc, launch, host)
    try {
      let response: SessionResponse | null = null
      const pairs = (values: Record<string, string>): { name: string; value: string }[] => Object.entries(values).map(([name, value]) => ({ name, value }))
      const http = init.agentCapabilities?.mcpCapabilities?.http ?? false
      for (const m of options.mcp) if (m.url && !http) host.log(`${launch.name} cannot use ${m.name}, because it only starts local extensions`)
      const mcpServers = options.mcp.filter((m) => !m.url || http).map((m) => (m.url
        ? { type: 'http', name: m.name, url: m.url, headers: pairs(m.headers) }
        : { name: m.name, command: m.command, args: m.args, env: pairs(m.env) }))
      if (options.resumeId && init.agentCapabilities?.loadSession) {
        // Loading replays the whole conversation as updates; Linkit already has it stored.
        session.replaying = true
        response = await rpc.request<SessionResponse | null>('session/load', { sessionId: options.resumeId, cwd: options.cwd, mcpServers }, 60_000)
          .then((r) => r ?? {})
          .catch((error: Error) => {
            host.log(`Could not resume the ${launch.name} session: ${error.message}`)
            return null
          })
        session.replaying = false
        if (response) {
          session.providerSessionId = options.resumeId
          session.resumed = true
        }
      }
      if (!response) {
        const created = await rpc.request<SessionResponse>('session/new', { cwd: options.cwd, mcpServers }, 60_000)
        response = created
        session.providerSessionId = created.sessionId!
      }
      if (options.model) {
        const { configId } = modelsFrom(response, false)
        const sessionId = session.providerSessionId
        await (configId
          ? rpc.request('session/set_config_option', { sessionId, configId, value: options.model }, 20_000)
          : rpc.request('session/set_model', { sessionId, modelId: options.model }, 20_000))
      }
      return session
    } catch (error) {
      rpc.close()
      if (isAuthError(error)) throw new Error(`${launch.name} is not signed in. ${(error as Error).message}`, { cause: error })
      throw error
    }
  }

  async send(prompt: PromptInput): Promise<TurnOutcome> {
    this.busy = true
    this.cancelled = false
    try {
      const { stopReason } = await this.rpc.request<PromptResponse>('session/prompt', {
        sessionId: this.providerSessionId,
        prompt: [{ type: 'text', text: prompt.text }, ...prompt.images.map((i) => ({ type: 'image', mimeType: i.mime, data: i.base64 }))]
      })
      if (stopReason === 'cancelled') return { status: 'cancelled' }
      if (stopReason === 'end_turn') return { status: 'complete' }
      const why = { max_tokens: 'reached its output limit', max_turn_requests: 'reached its step limit', refusal: 'declined to continue' }[stopReason]
      return { status: 'error', error: `${this.launch.name} ${why ?? `stopped (${stopReason})`}` }
    } catch (error) {
      if (this.cancelled) return { status: 'cancelled' }
      const message = (error as Error).message
      return { status: 'error', error: message, limit: isLimitError(message) }
    } finally {
      this.busy = false
    }
  }

  private update(u: SessionUpdate): void {
    this.host.emit({ type: 'alive' })
    switch (u.sessionUpdate) {
      case 'agent_message_chunk':
        if (u.content.type === 'text') this.host.emit({ type: 'text', text: u.content.text })
        break
      case 'tool_call': {
        const { kind } = KIND[u.kind ?? 'other']
        const detail: ActivityDetail = { files: filesOf(u.locations, u.content) }
        if (kind === 'command') detail.command = commandOf(u.rawInput, u.title)
        if (kind === 'edit' && u.content?.some((c) => c.type === 'diff')) detail.change = { text: contentText(u.content), whole: false }
        this.host.emit({ type: 'tool-start', callId: u.toolCallId, kind, title: u.title, detail })
        this.settle(u.toolCallId, u.status, u.content, u.locations)
        break
      }
      case 'tool_call_update':
        this.settle(u.toolCallId, u.status, u.content, u.locations)
        break
      case 'plan':
        this.host.emit({ type: 'plan', steps: u.entries.map((e) => ({ text: e.content, status: e.status === 'completed' ? 'done' : e.status === 'in_progress' ? 'running' : 'pending' })) })
        break
      case 'usage_update':
        this.host.emit({ type: 'usage', usage: { inputTokens: 0, outputTokens: 0, contextUsed: u.used, contextWindow: u.size } })
        break
    }
  }
  private settle(callId: string, status: string | null | undefined, content?: ToolCallContent[] | null, locations?: ToolCallLocation[] | null): void {
    if (status !== 'completed' && status !== 'failed') return
    const files = filesOf(locations, content)
    this.host.emit({ type: 'tool-end', callId, ok: status === 'completed', detail: { output: contentText(content), ...(files.length ? { files } : {}) } })
  }

  private async request(method: string, params: Record<string, unknown>): Promise<unknown> {
    if (method === 'session/request_permission') {
      const { toolCall, options } = params as unknown as RequestPermissionRequest
      const paths = filesOf(toolCall.locations, toolCall.content)
      const { action } = KIND[toolCall.kind ?? 'other']
      const title = toolCall.title ?? 'Use a tool'
      const command = action === 'command' ? commandOf(toolCall.rawInput, title) : undefined
      const decision = await this.host.approve({ kind: action, paths, title, detail: command ?? contentText(toolCall.content), ...(command ? { command } : {}) })
      if (decision !== 'reject' && decision !== 'cancel') for (const p of paths) this.approved.add(p)
      if (decision === 'cancel') void this.interrupt()
      const optionId = chooseOption(options, decision)
      return { outcome: optionId ? { outcome: 'selected', optionId } : { outcome: 'cancelled' } }
    }
    if (method === 'fs/read_text_file') {
      const path = params.path as string
      const decision = await this.host.approve({ kind: 'read', paths: [path], title: `Read ${path}`, detail: path })
      if (decision === 'reject' || decision === 'cancel') throw new RpcError('The user declined access to this file', -32000)
      const text = await readFile(path, 'utf8').catch(() => { throw new RpcError(`File not found: ${path}`, -32002) })
      if (params.line == null && params.limit == null) return { content: text }
      const from = Math.max(0, ((params.line as number | null) ?? 1) - 1)
      return { content: text.split('\n').slice(from, params.limit == null ? undefined : from + (params.limit as number)).join('\n') }
    }
    if (method === 'fs/write_text_file') {
      const path = params.path as string
      const content = params.content as string
      // A write the person already approved through request_permission is not asked about twice.
      if (!this.approved.delete(path)) {
        const decision = await this.host.approve({ kind: 'edit', paths: [path], title: `Write ${path}`, detail: content.slice(0, 20_000) })
        if (decision === 'reject' || decision === 'cancel') throw new RpcError('The user declined this change', -32000)
      }
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, content)
      return {}
    }
    throw new RpcError(`Unsupported request: ${method}`, -32601)
  }

  async interrupt(): Promise<void> {
    if (!this.busy) return
    this.cancelled = true
    this.rpc.notify('session/cancel', { sessionId: this.providerSessionId })
  }
  close(): void {
    this.rpc.close()
  }
}

/** Any agent that speaks the Agent Client Protocol over stdio. */
export function acpAdapter(ctx: AdapterContext, launch: AcpLaunch): AgentAdapter {
  return {
    ...launch,
    setup: 'program',
    capabilities: { models: true, resume: true, images: true, approvals: true, effort: false, usage: false },
    async detect() {
      const executable = ctx.executable(launch.id, launch.bin)
      const base = { auth: 'unknown' as const, authDetail: null }
      if (!executable) return { installed: false, version: null, executable: null, ...base }
      const version = await run(executable, ['--version'], { env: ctx.env(launch.id, null) })
      return { installed: true, version: version.code === 0 ? (version.stdout.trim().match(/\d+\.\d+[^\s]*/)?.[0] ?? null) : null, executable, ...base }
    },
    async probe(): Promise<Pick<Detection, 'auth' | 'authDetail' | 'models'>> {
      const cwd = tmpdir()
      const { rpc, init } = await start(ctx, launch, cwd, () => {})
      try {
        const session = await rpc.request<SessionResponse>('session/new', { cwd, mcpServers: [] }, 60_000)
        return { auth: 'signed-in', authDetail: null, models: modelsFrom(session, init.agentCapabilities?.promptCapabilities?.image ?? false).models }
      } catch (error) {
        if (isAuthError(error)) return { auth: 'signed-out', authDetail: (error as Error).message.slice(0, 300), models: [] }
        throw error
      } finally {
        rpc.close()
      }
    },
    open: (options, host) => AcpSession.open(ctx, launch, options, host)
  }
}

export const GEMINI: AcpLaunch = {
  id: 'gemini',
  name: 'Gemini CLI',
  provider: 'Google',
  theme: 'gemini',
  description: 'Runs the Gemini CLI you have installed, through the Agent Client Protocol.',
  bin: 'gemini',
  args: ['--acp'],
  installHelp: { command: 'npm install -g @google/gemini-cli', url: 'https://geminicli.com/docs/' },
  loginCommand: 'gemini',
  apiKeyEnv: 'GEMINI_API_KEY',
  notice: 'Since June 2026 Gemini CLI needs a paid API key or a Gemini Code Assist Standard or Enterprise licence. For a personal Google account, use Antigravity.'
}
export const ANTIGRAVITY: AcpLaunch = {
  id: 'antigravity',
  name: 'Antigravity',
  provider: 'Google',
  theme: 'gemini',
  description: 'Runs the Antigravity CLI you have installed, through the Agent Client Protocol.',
  bin: 'agy',
  args: ['acp'],
  installHelp: { command: process.platform === 'win32' ? 'irm https://antigravity.google/cli/install.ps1 | iex' : 'curl -fsSL https://antigravity.google/cli/install.sh | bash', url: 'https://antigravity.google/docs/cli/acp/' },
  loginCommand: 'agy acp --login',
  apiKeyEnv: null,
  notice: null
}
export const MUSE: AcpLaunch = {
  id: 'muse',
  name: 'Muse Code',
  provider: 'Meta',
  theme: 'muse',
  description: 'Runs the Muse Code you have installed, through the Agent Client Protocol.',
  bin: 'muse',
  args: ['acp'],
  installHelp: { command: process.platform === 'win32' ? 'irm https://dev.meta.ai/install.ps1 | iex' : 'curl -fsSL https://dev.meta.ai/install.sh | bash', url: 'https://dev.meta.ai/docs/muse-code' },
  loginCommand: 'muse login',
  apiKeyEnv: 'META_API_KEY',
  notice: 'Needs a Muse subscription or an API key from Meta. You sign in inside Muse Code itself.'
}
export const COPILOT: AcpLaunch = {
  id: 'copilot',
  name: 'GitHub Copilot',
  provider: 'GitHub',
  theme: 'copilot',
  description: 'Runs the Copilot CLI you have installed, through the Agent Client Protocol.',
  bin: 'copilot',
  args: ['--acp'],
  installHelp: { command: 'npm install -g @github/copilot', url: 'https://docs.github.com/copilot/how-tos/copilot-cli' },
  loginCommand: 'copilot login',
  apiKeyEnv: null,
  notice: 'Needs a GitHub account with Copilot. You sign in inside Copilot itself.'
}
