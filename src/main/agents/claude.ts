import { query, type CanUseTool, type Options, type Query, type SDKMessage, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import type { ActivityDetail, ActivityKind, AgentModel, PlanStep } from '@shared/types'
import { run } from '../services/exec'
import type { ProposedAction } from '../services/policy'
import {
  isLimitError, type AdapterContext, type AgentAdapter, type AgentSession, type Detection, type PromptInput, type SessionHost,
  type SessionOptions, type TurnOutcome
} from './types'

const WRITE_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit']
/** Claude Code tracks its plan with the Task tools; versions before them used TodoWrite. */
const PLAN_TOOLS = ['TodoWrite', 'TaskCreate', 'TaskUpdate']
const planStatus = (status: string): PlanStep['status'] => (status === 'completed' ? 'done' : status === 'in_progress' ? 'running' : 'pending')
type Input = Record<string, unknown>
const str = (value: unknown): string => (typeof value === 'string' ? value : '')

/** Describes a Claude Code tool call in NeuroDesk's own terms. */
export function describeTool(name: string, input: Input): { kind: ActivityKind; title: string; detail: ActivityDetail; action: ProposedAction } {
  const file = str(input.file_path) || str(input.notebook_path) || str(input.path)
  const files = file ? [file] : []
  if (name === 'Bash' || name === 'PowerShell') {
    const command = str(input.command)
    return { kind: 'command', title: str(input.description) || command, detail: { command }, action: { kind: 'command', command } }
  }
  if (WRITE_TOOLS.includes(name)) return { kind: 'edit', title: name === 'Write' ? 'Write file' : 'Edit file', detail: { files, change: name === 'Write' ? { text: str(input.content), whole: true } : { text: editPreview(input), whole: false } }, action: { kind: 'edit', paths: files } }
  if (name === 'Read') return { kind: 'read', title: 'Read file', detail: { files }, action: { kind: 'read', paths: files } }
  if (name === 'Glob' || name === 'Grep' || name === 'LS') {
    return { kind: 'search', title: `Search for ${str(input.pattern) || file}`, detail: { files, text: str(input.pattern) }, action: { kind: 'read', paths: files } }
  }
  if (name === 'WebFetch' || name === 'WebSearch') {
    const target = str(input.url) || str(input.query)
    return { kind: 'web', title: `${name === 'WebFetch' ? 'Open' : 'Search the web for'} ${target}`, detail: { text: target }, action: { kind: 'network' } }
  }
  if (PLAN_TOOLS.includes(name)) return { kind: 'tool', title: name === 'TaskCreate' ? `Plan: ${str(input.subject)}` : 'Update plan', detail: { text: '' }, action: { kind: 'tool' } }
  return { kind: 'tool', title: name.replace(/^mcp__(.+?)__/, '$1: '), detail: { text: JSON.stringify(input).slice(0, 2000) }, action: { kind: 'tool' } }
}

function resultText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map((b: { type?: string; text?: string }) => (b.type === 'text' ? (b.text ?? '') : '')).join('\n')
}

/** Feeds prompts to one long-lived query. */
class PromptQueue implements AsyncIterable<SDKUserMessage> {
  private items: SDKUserMessage[] = []
  private wake: (() => void) | null = null
  private done = false
  push(item: SDKUserMessage): void {
    this.items.push(item)
    this.wake?.()
  }
  end(): void {
    this.done = true
    this.wake?.()
  }
  async *[Symbol.asyncIterator](): AsyncGenerator<SDKUserMessage> {
    for (;;) {
      while (this.items.length > 0) yield this.items.shift()!
      if (this.done) return
      await new Promise<void>((resolve) => (this.wake = resolve))
      this.wake = null
    }
  }
}

class ClaudeSession implements AgentSession {
  providerSessionId: string | null
  resumed: boolean
  private readonly prompts = new PromptQueue()
  private readonly query: Query
  private readonly abort = new AbortController()
  private turn: ((outcome: TurnOutcome) => void) | null = null
  private interrupted = false
  private lastError = ''
  private limited = false
  private dead: string | null = null
  private readonly sessionTools = new Set<string>()
  private readonly plan = new Map<string, PlanStep>()
  private readonly planCalls = new Map<string, { name: string; input: Input }>()

  constructor(executable: string, env: NodeJS.ProcessEnv, options: SessionOptions, private readonly host: SessionHost) {
    this.providerSessionId = options.resumeId
    this.resumed = options.resumeId !== null
    const readOnly = options.permission === 'read-only'
    const settings: Options = {
      cwd: options.cwd,
      env,
      pathToClaudeCodeExecutable: executable,
      abortController: this.abort,
      includePartialMessages: true,
      systemPrompt: { type: 'preset', preset: 'claude_code' },
      // Loads CLAUDE.md and the person's own Claude Code settings, as the terminal does.
      settingSources: ['user', 'project', 'local'],
      permissionMode: 'default',
      canUseTool: this.canUseTool,
      stderr: (line) => host.log(line.trimEnd())
    }
    if (options.mcp.length) {
      settings.mcpServers = Object.fromEntries(options.mcp.map((m) => [m.name, m.url
        ? { type: 'http' as const, url: m.url, headers: m.headers }
        : { type: 'stdio' as const, command: m.command, args: m.args, env: m.env }]))
    }
    if (readOnly) settings.disallowedTools = [...WRITE_TOOLS, 'Bash', 'PowerShell']
    if (options.model) settings.model = options.model
    if (options.effort) settings.effort = options.effort as NonNullable<Options['effort']>
    if (options.resumeId) settings.resume = options.resumeId
    this.query = query({ prompt: this.prompts, options: settings })
    void this.consume()
  }

  private readonly canUseTool: CanUseTool = async (name, input, { suggestions, decisionReason, blockedPath, title }) => {
    const { action, detail } = describeTool(name, input)
    if (name === 'AskUserQuestion') return { behavior: 'deny', message: 'Ask the question in your reply instead; this app shows it as text.' }
    if (blockedPath) action.paths = [...(action.paths ?? []), blockedPath]
    const key = `${name}:${action.command ?? ''}`
    if (this.sessionTools.has(key)) return { behavior: 'allow' }
    const body = action.kind === 'edit' ? editPreview(input) : (detail.command ?? detail.text ?? '')
    const decision = await this.host.approve({
      ...action,
      title: title ?? (action.kind === 'command' ? 'Run a command' : action.kind === 'edit' ? `${name === 'Write' ? 'Write' : 'Edit'} ${detail.files?.[0] ?? 'a file'}` : `Use ${name.replace(/^mcp__(.+?)__/, '$1: ')}`),
      detail: body,
      reason: decisionReason
    })
    if (decision === 'once') return { behavior: 'allow' }
    if (decision === 'session') {
      if (action.kind === 'command') this.sessionTools.add(key)
      // Only session-scoped rules: NeuroDesk never writes to the person's Claude Code settings.
      const updates = action.kind === 'command' ? [] : (suggestions ?? []).map((s) => ({ ...s, destination: 'session' as const }))
      return { behavior: 'allow', updatedPermissions: updates }
    }
    if (decision === 'cancel') this.interrupted = true
    return { behavior: 'deny', message: 'The user declined this action.', interrupt: decision === 'cancel' }
  }

  private async consume(): Promise<void> {
    try {
      for await (const message of this.query) this.handle(message)
      this.dead = 'Claude Code ended the session'
    } catch (error) {
      this.dead = error instanceof Error ? error.message : String(error)
    }
    if (this.turn) this.finish(this.interrupted ? { status: 'cancelled' } : { status: 'error', error: this.lastError || this.dead, limit: this.limited })
    this.host.closed()
  }

  private handle(message: SDKMessage): void {
    if ('session_id' in message && message.session_id) this.providerSessionId = message.session_id
    this.host.emit({ type: 'alive' })
    switch (message.type) {
      case 'stream_event':
        if (message.parent_tool_use_id === null && message.event.type === 'content_block_delta' && message.event.delta.type === 'text_delta') {
          this.host.emit({ type: 'text', text: message.event.delta.text })
        }
        break
      case 'assistant': {
        if (message.error) {
          this.lastError = resultText(message.message.content) || message.error
          if (message.error === 'rate_limit') this.limited = true
        }
        for (const block of message.message.content) {
          if (block.type === 'tool_use') {
            const input = block.input as Input
            if (PLAN_TOOLS.includes(block.name)) this.planCalls.set(block.id, { name: block.name, input })
            const { kind, title, detail } = describeTool(block.name, input)
            this.host.emit({ type: 'tool-start', callId: block.id, kind, title, detail })
          } else if (block.type === 'text' && message.parent_tool_use_id === null) {
            this.host.emit({ type: 'text', text: '\n\n' })
          }
        }
        break
      }
      case 'user':
        if (Array.isArray(message.message.content)) {
          for (const block of message.message.content) {
            if (block.type !== 'tool_result') continue
            const plan = this.planCalls.get(block.tool_use_id)
            this.planCalls.delete(block.tool_use_id)
            if (plan && !block.is_error) this.updatePlan(plan.name, plan.input, message.tool_use_result)
            const output = resultText(block.content).replace(/^<tool_use_error>|<\/tool_use_error>$/g, '')
            this.host.emit({ type: 'tool-end', callId: block.tool_use_id, ok: !block.is_error, detail: { output: output.slice(0, 60_000) } })
          }
        }
        break
      case 'rate_limit_event':
        if (message.rate_limit_info.status === 'rejected') this.limited = true
        break
      case 'result': {
        const totals = Object.values(message.modelUsage ?? {})
        const main = totals.toSorted((a, b) => b.outputTokens - a.outputTokens)[0]
        const u = message.usage
        this.host.emit({
          type: 'usage',
          usage: {
            inputTokens: u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
            outputTokens: u.output_tokens,
            cachedTokens: u.cache_read_input_tokens ?? 0,
            costUsd: message.total_cost_usd,
            ...(main?.contextWindow ? { contextWindow: main.contextWindow } : {})
          }
        })
        if (this.interrupted) this.finish({ status: 'cancelled' })
        else if (message.subtype === 'success' && !message.is_error) this.finish({ status: 'complete' })
        else {
          const text = message.subtype === 'success' ? message.result : message.errors?.join('\n') || message.subtype.replaceAll('_', ' ')
          this.finish({ status: 'error', error: this.lastError || text, limit: this.limited || isLimitError(text) })
        }
        break
      }
    }
  }

  /** Applied only once Claude Code confirms the call, so a plan never shows steps that were refused. */
  private updatePlan(name: string, input: Input, result: unknown): void {
    if (name === 'TodoWrite') {
      this.plan.clear()
      for (const [i, t] of ((input.todos ?? []) as { content: string; status: string }[]).entries()) this.plan.set(String(i), { text: t.content, status: planStatus(t.status) })
    } else if (name === 'TaskCreate') {
      const task = (result as { task?: { id: string } } | undefined)?.task
      if (!task) return
      this.plan.set(task.id, { text: str(input.subject), status: 'pending' })
    } else {
      const step = this.plan.get(str(input.taskId))
      if (!step) return
      if (input.status === 'deleted') this.plan.delete(str(input.taskId))
      else this.plan.set(str(input.taskId), { text: str(input.subject) || step.text, status: input.status ? planStatus(str(input.status)) : step.status })
    }
    this.host.emit({ type: 'plan', steps: [...this.plan.values()] })
  }

  private finish(outcome: TurnOutcome): void {
    const turn = this.turn
    this.turn = null
    turn?.(outcome)
  }

  async ready(): Promise<void> {
    await this.query.initializationResult()
  }

  send(prompt: PromptInput): Promise<TurnOutcome> {
    if (this.dead) return Promise.resolve({ status: 'error', error: this.dead })
    this.interrupted = false
    this.limited = false
    this.lastError = ''
    const images = prompt.images.map((i) => ({
      type: 'image' as const, source: { type: 'base64' as const, media_type: i.mime as 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp', data: i.base64 }
    }))
    return new Promise((resolve) => {
      this.turn = resolve
      this.prompts.push({ type: 'user', parent_tool_use_id: null, message: { role: 'user', content: [...images, { type: 'text', text: prompt.text }] } })
    })
  }
  async interrupt(): Promise<void> {
    if (!this.turn) return
    this.interrupted = true
    await this.query.interrupt()
  }
  close(): void {
    this.dead ??= 'The session was closed'
    this.prompts.end()
    this.query.close()
  }
}

function editPreview(input: Input): string {
  if (typeof input.content === 'string') return input.content.slice(0, 20_000)
  const edits = Array.isArray(input.edits) ? (input.edits as Input[]) : [input]
  const mark = (text: string, sign: string): string => text.split('\n').map((l) => `${sign} ${l}`).join('\n')
  return edits.map((e) => `${mark(str(e.old_string), '-')}\n${mark(str(e.new_string), '+')}`).join('\n\n').slice(0, 20_000)
}

export function claudeAdapter(ctx: AdapterContext): AgentAdapter {
  const id = 'claude'
  const apiKeyEnv = 'ANTHROPIC_API_KEY'
  // The plan panel needs the task tools, which newer models only get when asked for.
  const env = (): NodeJS.ProcessEnv => ({ CLAUDE_CODE_ENABLE_TODO_TOOLS: '1', ...ctx.env(id, apiKeyEnv), CLAUDE_AGENT_SDK_CLIENT_APP: `neurodesk-ai/${ctx.version}` })
  const exe = (): string => {
    const found = ctx.executable(id, 'claude')
    if (!found) throw new Error('Claude Code is not installed')
    return found
  }
  const auth = async (executable: string): Promise<Pick<Detection, 'auth' | 'authDetail'>> => {
    const { stdout } = await run(executable, ['auth', 'status', '--json'], { env: env() })
    try {
      const status = JSON.parse(stdout) as { loggedIn: boolean; authMethod?: string; subscriptionType?: string }
      if (!status.loggedIn) return { auth: 'signed-out', authDetail: null }
      return { auth: 'signed-in', authDetail: status.subscriptionType ? `Claude ${status.subscriptionType} plan` : (/key/i.test(status.authMethod ?? '') ? 'API key' : (status.authMethod ?? null)) }
    } catch {
      return { auth: 'unknown', authDetail: 'This version of Claude Code does not report its sign-in status' }
    }
  }
  return {
    id,
    name: 'Claude Code',
    provider: 'Anthropic',
    theme: 'claude',
    description: 'Runs the Claude Code you have installed, through the official Agent SDK.',
    setup: 'program',
    capabilities: { models: true, resume: true, images: true, approvals: true, effort: true, usage: true },
    installHelp: { command: process.platform === 'win32' ? 'irm https://claude.ai/install.ps1 | iex' : 'curl -fsSL https://claude.ai/install.sh | bash', url: 'https://code.claude.com/docs/en/setup' },
    loginCommand: 'claude auth login',
    apiKeyEnv,
    notice: 'Needs a paid Claude plan or a Console account. You sign in inside Claude Code itself, and NeuroDesk never sees or stores that login.',
    async detect() {
      const executable = ctx.executable(id, 'claude')
      if (!executable) return { installed: false, version: null, executable: null, auth: 'unknown', authDetail: null }
      const version = await run(executable, ['--version'])
      if (version.code !== 0) return { installed: true, version: null, executable, auth: 'unknown', authDetail: null, error: version.stderr.trim().slice(0, 300) || 'Claude Code did not start' }
      return { installed: true, version: version.stdout.trim().split(' ')[0] ?? null, executable, ...(await auth(executable)) }
    },
    async probe() {
      const executable = exe()
      const prompts = new PromptQueue()
      const q = query({ prompt: prompts, options: { env: env(), pathToClaudeCodeExecutable: executable, settingSources: ['user'], persistSession: false } })
      const drain = (async () => { for await (const _ of q) void _ })().catch(() => {})
      try {
        const listed = await Promise.race([
          q.supportedModels(),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Claude Code did not finish starting within 30 seconds')), 30_000).unref())
        ])
        const models: AgentModel[] = listed.map((m) => ({
          id: m.value, name: m.displayName, description: m.description, supportsImages: true,
          ...(m.supportsEffort && m.supportedEffortLevels ? { efforts: m.supportedEffortLevels } : {})
        }))
        return { models, ...(await auth(executable)) }
      } finally {
        prompts.end()
        q.close()
        await drain
      }
    },
    async open(options, host) {
      const session = new ClaudeSession(exe(), env(), options, host)
      await session.ready()
      return session
    }
  }
}
