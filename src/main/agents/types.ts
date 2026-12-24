import type { ActivityDetail, ActivityKind, AgentCapabilities, AgentModel, AgentSetup, ApprovalDecision, AuthState, PermissionProfile, PlanStep, ThemeId, Usage } from '@shared/types'
import type { FreeQuota } from './direct/quota'
import type { ProposedAction } from '../services/policy'

/** What every provider reports, already translated out of its own protocol. */
export type AgentEvent =
  | { type: 'text'; text: string }
  | { type: 'tool-start'; callId: string; kind: ActivityKind; title: string; detail: ActivityDetail }
  | { type: 'tool-output'; callId: string; text: string }
  | { type: 'tool-end'; callId: string; ok: boolean; detail?: ActivityDetail }
  | { type: 'plan'; steps: PlanStep[] }
  | { type: 'usage'; usage: Usage }
  /** Which model is being asked now, and a remark when it is slow to answer. */
  | { type: 'model'; name: string; note: string | null }
  /** Something arrived that is not shown, such as thinking. It proves that the agent is not stuck. */
  | { type: 'alive' }
  | { type: 'notice'; level: 'info' | 'warn'; text: string }

export interface ApprovalAsk extends ProposedAction {
  title: string
  detail: string
  reason?: string
}

export interface SessionHost {
  emit(event: AgentEvent): void
  /** Applies the permission profile and, when it says to ask, waits for the person. */
  approve(ask: ApprovalAsk): Promise<ApprovalDecision>
  log(message: string): void
  /** Leaves a command running after the turn, such as a web server, and returns what it printed first. */
  serve(command: string): Promise<string>
  /** The provider process ended outside a turn. */
  closed(): void
}

export interface SessionOptions {
  cwd: string
  model: string | null
  effort: string | null
  permission: PermissionProfile
  /** Another model of the same company may answer when the chosen one is busy. */
  switchWhenBusy: boolean
  resumeId: string | null
  /** Extension servers the person set up, ready to start. */
  mcp: McpLaunch[]
}

export interface McpLaunch {
  name: string
  /** Empty when `url` is set. */
  command: string
  args: string[]
  env: Record<string, string>
  url: string
  headers: Record<string, string>
}

export interface PromptInput {
  text: string
  images: { path: string; mime: string; base64: string }[]
  /** Light enough for a small, fast model. */
  quick: boolean
  /** Small, clear work that needs little thinking. */
  brief: boolean
  /** Only a greeting or thanks: nothing in the project needs to be looked at. */
  greeting: boolean
}

export interface TurnOutcome {
  status: 'complete' | 'cancelled' | 'error'
  error?: string
  /** True when the provider reported a usage or rate limit. */
  limit?: boolean
  /** The service was too busy to answer, or never did. */
  busy?: boolean
  /** The free requests of the day are gone. */
  freeLimitOver?: boolean
  /** Nothing arrived for so long that it was stopped. */
  slow?: boolean
}

export interface AgentSession {
  readonly providerSessionId: string | null
  /** False when `resumeId` was given but the provider could not load it and began a new session. */
  readonly resumed: boolean
  send(prompt: PromptInput): Promise<TurnOutcome>
  interrupt(): Promise<void>
  close(): void
}

export interface Detection {
  installed: boolean
  version: string | null
  executable: string | null
  auth: AuthState
  authDetail: string | null
  models?: AgentModel[]
  error?: string | null
}

export interface AgentAdapter {
  readonly id: string
  readonly name: string
  readonly provider: string
  readonly theme: ThemeId
  readonly description: string
  readonly capabilities: AgentCapabilities
  /** What the person has to provide: a program on this computer, or an API key. */
  readonly setup: AgentSetup
  readonly installHelp: { command: string; url: string }
  readonly loginCommand: string | null
  /** What can be used without paying. */
  readonly free?: string | null
  readonly apiKeyEnv: string | null
  readonly notice: string | null
  /** Linkit runs this agent's tools itself, so nothing can change before `approve` is called. */
  readonly runsOwnTools?: boolean
  detect(): Promise<Detection>
  /** Starts the provider, completes its handshake and returns what it reports. Uses no model tokens. */
  probe(): Promise<Pick<Detection, 'auth' | 'authDetail' | 'models'>>
  open(options: SessionOptions, host: SessionHost): Promise<AgentSession>
  /** Asks the provider to begin its own sign-in and returns the address to open, when it supports that. */
  login?(): Promise<string>
}

export interface AdapterContext {
  /** Runs Ollama for as long as the app is open. False when it does not start. */
  startOllama(executable: string): Promise<boolean>
  executable(id: string, name: string): string | null
  /** Environment for the child process, including a stored API key when the person saved one. */
  env(id: string, apiKeyEnv: string | null): NodeJS.ProcessEnv
  /** A stored API key, for agents Linkit calls directly. */
  key(id: string): string | null
  /** Whether a key is saved, without reading it. */
  hasKey(id: string): boolean
  /** Models the service listed when it was last connected. */
  models(id: string): AgentModel[]
  /** Counts requests, for a service with a free limit. */
  quota(id: string): FreeQuota | null
  /** Models that were just slow or busy, and until when to leave them alone. */
  resting: Map<string, number>
  version: string
}

export const isLimitError = (text: string): boolean => /usage limit|rate.?limit|quota|too many requests|\b429\b|out of credits/i.test(text)
