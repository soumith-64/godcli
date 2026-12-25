import type { Hardware } from './local-models'
import type { ProblemKind } from './problems'

export type ThemeId = 'claude' | 'codex' | 'gemini' | 'copilot' | 'muse' | 'ollama' | 'neurodesk'

/** Built-in agents have fixed ids; user-defined ACP agents use `custom:<slug>`. */
export type AgentId = string
/** `full` runs any command that is not recognised as risky. */
export type PermissionProfile = 'read-only' | 'manual' | 'automatic' | 'full'

export interface Project {
  id: string
  name: string
  path: string
  createdAt: number
  lastOpenedAt: number
  /** False when the folder has been moved or deleted since it was added. */
  exists: boolean
}

export interface FileEntry {
  name: string
  /** Project-relative path with forward slashes. */
  path: string
  isDir: boolean
  ignored: boolean
}

export interface FileContent {
  path: string
  content: string
  mtimeMs: number
  size: number
  kind: 'text' | 'binary' | 'image' | 'too-large'
  /** Present for images. */
  dataUrl?: string
}

export type SaveResult = { ok: true; mtimeMs: number } | { ok: false; reason: 'conflict'; mtimeMs: number }

export interface SearchHit {
  path: string
  line: number
  preview: string
}

export interface Conversation {
  id: string
  projectId: string
  title: string
  agentId: AgentId
  model: string | null
  effort: string | null
  permission: PermissionProfile
  draft: string
  /** Id of an entry in Settings.roles. */
  role: string | null
  /** Folder of this conversation's own copy of the project, when it works apart from it. */
  workspace: string | null
  /** Conversations started together to compare their answers. */
  groupId: string | null
  createdAt: number
  updatedAt: number
}

export interface Attachment {
  id: string
  name: string
  mime: string
  size: number
}

/** A picture, or the text of a document as `text/plain`. */
export interface PendingAttachment {
  name: string
  mime: string
  /** Base64 without a data: prefix. */
  data: string
}

export type MessageRole = 'user' | 'assistant' | 'handover'
export type MessageStatus = 'streaming' | 'complete' | 'error' | 'cancelled'

export interface Message {
  id: string
  conversationId: string
  turnId: string | null
  role: MessageRole
  agentId: AgentId | null
  content: string
  status: MessageStatus
  createdAt: number
  attachments: Attachment[]
  /** The model that wrote it, for models Linkit calls itself. */
  model?: string | null
  /** Milliseconds until its first word. */
  firstWordMs?: number | null
}

export type ActivityKind =
  | 'prompt'
  | 'read'
  | 'edit'
  | 'search'
  | 'command'
  | 'web'
  | 'tool'
  | 'approval'
  | 'error'
  | 'switch'
  | 'memory'
  | 'checkpoint'
  | 'git'
  | 'turn'

export type ActivityStatus = 'running' | 'waiting' | 'done' | 'failed' | 'cancelled'

export interface ActivityEvent {
  id: string
  projectId: string
  conversationId: string | null
  turnId: string | null
  agentId: AgentId | null
  kind: ActivityKind
  title: string
  status: ActivityStatus
  startedAt: number
  endedAt: number | null
  /** Paths, command text, output and exit code as reported by the provider. */
  detail: ActivityDetail
}

export interface ActivityDetail {
  command?: string
  output?: string
  exitCode?: number | null
  /** The free requests of the day are gone, so the window offers ways to carry on. */
  freeLimitOver?: boolean
  files?: string[]
  text?: string
  /** What kind of problem stopped the agent, and the agent that carried on instead. */
  problem?: ProblemKind
  handedTo?: string
  /** The shared notes this step gave to an agent or wrote down, and which agent had learned them. */
  notes?: { title: string; from: string | null }[]
  /** What an edit writes: the whole file, or only the changed lines, marked + and -. */
  change?: { text: string; whole: boolean }
}

export interface PlanStep {
  text: string
  status: 'pending' | 'running' | 'done'
}

export interface Usage {
  inputTokens: number
  outputTokens: number
  cachedTokens?: number
  contextUsed?: number
  contextWindow?: number
  costUsd?: number
}

export interface ApprovalRequest {
  id: string
  conversationId: string
  projectId: string
  agentId: AgentId
  kind: 'command' | 'edit' | 'read' | 'network' | 'tool'
  title: string
  detail: string
  reason?: string
  risk: 'normal' | 'high'
  createdAt: number
}
/** `commands` also allows every later command in the conversation that is not recognised as risky. */
export type ApprovalDecision = 'once' | 'session' | 'commands' | 'reject' | 'cancel'

export interface AgentModel {
  id: string
  name: string
  description?: string
  efforts?: string[]
  supportsImages?: boolean
}

export type AuthState = 'signed-in' | 'signed-out' | 'unknown'

export interface AgentCapabilities {
  models: boolean
  resume: boolean
  images: boolean
  approvals: boolean
  effort: boolean
  usage: boolean
  /** Linkit can choose a model for each message. */
  autoModel?: boolean
}

export type AgentSetup = 'program' | 'key'

export interface AgentInfo {
  id: AgentId
  name: string
  provider: string
  theme: ThemeId
  description: string
  setup: AgentSetup
  /** The program was found, or the key was saved. */
  installed: boolean
  version: string | null
  executable: string | null
  auth: AuthState
  authDetail: string | null
  /** True once a provider process has completed a real handshake in this app run. */
  connected: boolean
  activeSessions: number
  models: AgentModel[]
  capabilities: AgentCapabilities
  installHelp: { command: string; url: string }
  /** Command the person runs in a terminal to sign in with the provider's own flow. */
  loginCommand: string | null
  /** Environment variable that carries a stored API key, when supported. */
  apiKeyEnv: string | null
  hasApiKey: boolean
  notice: string | null
  error: string | null
  custom: boolean
  freeUse: FreeUse[]
  /** What the company lets people use without paying, in one or two sentences. */
  free: string | null
}

/** A local model that is being downloaded. Sizes are in bytes, as Ollama reports them. */
export interface Pull {
  model: string
  status: string
  done: number
  total: number
  error: string | null
}
export interface LocalState {
  hardware: Hardware
  /** Whether Linkit can install Ollama itself here. */
  canInstall: boolean
  /** Free disk space in GB. */
  free: number | null
  installed: boolean
  pulls: Pull[]
}

export interface CustomAgent {
  id: AgentId
  name: string
  command: string
  args: string[]
  palette: { primary: string; accent: string; secondary: string; background: string } | null
}

/** A person-written instruction set that can be given to any agent. */
export interface Role {
  id: string
  name: string
  instructions: string
  /** Starts the conversation in read-only mode. */
  readOnly: boolean
}

/** Markdown rules for members of a team. */
export interface RuleSet {
  id: string
  name: string
  text: string
}
export interface OrchestraMember {
  id: string
  name: string
  part: 'lead' | 'worker' | 'reviewer'
  /** Null shares the connected agents out. */
  agentId: AgentId | null
  model: string | null
  instructions: string
  /** Rule sets for this member only. */
  rules: string[]
}
export interface OrchestraTeam {
  id: string
  name: string
  description: string
  /** Rule sets for everyone. */
  rules: string[]
  members: OrchestraMember[]
}
export interface OrchestraStep {
  id: string
  memberId: string
  kind: 'plan' | 'work' | 'review' | 'fix'
  title: string
  instructions: string
  status: 'waiting' | 'running' | 'done' | 'failed'
  /** The agent that really did it, which differs from the member's own when another had to take over. */
  agentId: AgentId | null
  startedAt: number | null
  endedAt: number | null
}
export interface OrchestraRun {
  id: string
  projectId: string
  conversationId: string
  task: string
  team: OrchestraTeam
  /** One for each member, in the same order. */
  cast: { agentId: AgentId; model: string | null }[]
  steps: OrchestraStep[]
  status: 'running' | 'done' | 'failed' | 'stopped'
  /** What the person has to know when it did not finish. */
  note: string | null
  startedAt: number
  endedAt: number | null
}

/** A Model Context Protocol server, offered to every agent. Secret values live in the credential store. */
export interface McpServer {
  id: string
  name: string
  /** One of these is set: a program to run, or an address to call. */
  command: string
  args: string[]
  url: string
  /** Names only. For an address, a single name is sent as a request header. */
  secrets: string[]
  enabled: boolean
}

export interface PermissionRules {
  /** Commands that start this way run without asking, unless they are risky. */
  allow: string[]
  /** Commands containing these words are always refused. */
  block: string[]
  /** Folders outside the project that agents may use as if they were inside it. */
  folders: string[]
}

export type ApplyResult = { ok: true; files: number } | { ok: false; conflicts: string[]; files: number }

export interface RunningProcess {
  id: string
  /** A `server` is a command an agent left running. */
  kind: 'agent' | 'terminal' | 'server'
  title: string
  agentId: AgentId | null
  conversationId: string | null
  busy: boolean
  startedAt: number
  url?: string | null
}

/** A service or local server with an OpenAI-compatible chat interface. Its key lives in the credential store. */
export interface CustomProvider {
  id: AgentId
  name: string
  baseUrl: string
}

export type FileChangeKind = 'added' | 'modified' | 'deleted'

export interface FileChange {
  id: string
  projectId: string
  conversationId: string
  turnId: string
  agentId: AgentId
  path: string
  kind: FileChangeKind
  additions: number
  deletions: number
  reverted: boolean
  /** Made in a separate copy of the project, so not in the project itself. */
  inCopy: boolean
  createdAt: number
}

/** A difference between a separate copy and the project it was made from. */
export interface CopyChange {
  path: string
  kind: FileChangeKind
  additions: number
  deletions: number
}

export interface DiffContent {
  path: string
  before: string
  after: string
  binary: boolean
}

export type RevertResult = { ok: true } | { ok: false; reason: 'modified-since' | 'unavailable' }

export const MEMORY_CATEGORIES = [
  'overview',
  'requirements',
  'stack',
  'architecture',
  'database',
  'preferences',
  'design',
  'conventions',
  'completed',
  'pending',
  'problem',
  'solution',
  'decision',
  'deployment',
  'summary',
  'milestone'
] as const
export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number]

export const MEMORY_LABELS: Record<MemoryCategory, string> = {
  overview: 'Project overview',
  requirements: 'Requirements',
  stack: 'Technology stack',
  architecture: 'Architecture',
  database: 'Database',
  preferences: 'Preferences',
  design: 'Design guidelines',
  conventions: 'Coding conventions',
  completed: 'Completed work',
  pending: 'Pending work',
  problem: 'Known problems',
  solution: 'Solutions',
  decision: 'Decisions',
  deployment: 'Deployment',
  summary: 'Summaries',
  milestone: 'Milestones'
}

/** Shared memory lives in the project folder, as text. */
export const MEMORY_FOLDER = '.linkit'
/** The folder's name until 0.7.0. It is renamed the first time a project is used. */
export const EARLIER_MEMORY_FOLDER = '.neurodesk'
export const MEMORY_FILE = '.linkit/MEMORY.md'

export interface Memory {
  id: string
  projectId: string
  category: MemoryCategory
  title: string
  content: string
  source: 'user' | 'automatic' | 'import'
  agentId: AgentId | null
  conversationId: string | null
  pinned: boolean
  archived: boolean
  outdated: boolean
  shared: boolean
  createdAt: number
  updatedAt: number
}
export type MemoryInput = Pick<Memory, 'category' | 'title' | 'content'>
export type MemoryPatch = Partial<Pick<Memory, 'category' | 'title' | 'content' | 'pinned' | 'archived' | 'outdated' | 'shared'>>

export const TASK_STATUSES = ['todo', 'in-progress', 'waiting', 'blocked', 'completed', 'failed', 'cancelled'] as const
export type TaskStatus = (typeof TASK_STATUSES)[number]
export const TASK_LABELS: Record<TaskStatus, string> = {
  todo: 'To do',
  'in-progress': 'In progress',
  waiting: 'Waiting for approval',
  blocked: 'Blocked',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled'
}

export interface Task {
  id: string
  projectId: string
  title: string
  description: string
  status: TaskStatus
  priority: 'low' | 'normal' | 'high'
  agentId: AgentId | null
  conversationId: string | null
  createdAt: number
  completedAt: number | null
}

export interface GitFile {
  path: string
  staged: boolean
  /** Porcelain letter: M, A, D, R, U or ?. */
  code: string
  conflicted: boolean
}
export interface GitStatus {
  available: boolean
  isRepo: boolean
  branch: string | null
  upstream: string | null
  ahead: number
  behind: number
  files: GitFile[]
}
export interface GitCommit {
  hash: string
  subject: string
  author: string
  date: number
}

export interface TerminalInfo {
  id: string
  title: string
  projectId: string | null
}

export interface LogEntry {
  time: number
  level: 'info' | 'warn' | 'error'
  scope: string
  message: string
}

export type Season = 'winter' | 'spring' | 'summer' | 'autumn' | 'monsoon'

export interface Settings {
  onboarded: boolean
  colorMode: 'dark' | 'light'
  /** `auto` follows the active agent. */
  theme: 'auto' | ThemeId
  environmentEffects: boolean
  /** What moves around the message box. */
  chatEffect: 'snow' | 'particles' | 'off'
  /** Show an agent's files and commands beside the conversation as it works. */
  followAgent: boolean
  season: 'auto' | 'none' | Season
  region: string
  timeLighting: boolean
  animationIntensity: number
  reducedMotion: 'system' | 'on' | 'off'
  batterySaver: boolean
  transparency: boolean
  highContrast: boolean
  uiScale: number
  editorFontSize: number
  editorMinimap: boolean
  editorWordWrap: boolean
  editorAutosave: boolean
  terminalFontSize: number
  terminalShell: string
  defaultAgent: AgentId
  defaultPermission: PermissionProfile
  automaticMemory: boolean
  memoryBudget: number
  /** Agent ids that must never receive project memory. */
  memoryBlockedAgents: AgentId[]
  checkpoints: boolean
  /** Days to keep history; 0 keeps it until deleted by hand. */
  retentionDays: number
  customAgents: CustomAgent[]
  customProviders: CustomProvider[]
  executableOverrides: Record<string, string>
  /** Takes over, with a handover, when another agent is at its limit, busy, slow or stuck: one agent, any that is connected, or none. */
  limitFallback: AgentId | 'auto' | null
  /** Whether an agent that sends nothing for `slowAfter` seconds counts as stuck. */
  switchWhenSlow: boolean
  slowAfter: number
  /** The person's own teams and rules, and their versions of the ready-made ones. */
  teams: OrchestraTeam[]
  ruleSets: RuleSet[]
  /** Let another model of the same company answer when the chosen one is busy. */
  switchWhenBusy: boolean
  /** Agents the person disconnected, which are not connected again by themselves. */
  disconnected: AgentId[]
  /** Keeps a Google AI Studio key inside the free limits. */
  freeLimit: FreeLimit
  roles: Role[]
  mcpServers: McpServer[]
  permissionRules: PermissionRules
  bookmarks: { projectId: string; path: string }[]
  /** Ollama model that ranks memories by meaning. Empty means keywords only. */
  embeddingModel: string
  layout: LayoutState
}

export interface FreeLimit {
  on: boolean
  /** Requests a day for each Flash model, and for each Flash-Lite model. */
  flash: number
  lite: number
}
/** Free requests used today, counted by Linkit. */
export interface FreeUse {
  model: string
  used: number
  limit: number
  resetsAt: number
}

export interface LayoutState {
  /** The names beside the icons on the left. */
  railOpen: boolean
  sidebar: boolean
  sidebarWidth: number
  intel: boolean
  intelWidth: number
  bottom: boolean
  bottomHeight: number
}

export const DEFAULT_SETTINGS: Settings = {
  onboarded: false,
  colorMode: 'dark',
  theme: 'auto',
  environmentEffects: true,
  chatEffect: 'snow',
  followAgent: true,
  season: 'auto',
  region: 'auto',
  timeLighting: true,
  animationIntensity: 0.6,
  reducedMotion: 'system',
  batterySaver: false,
  transparency: true,
  highContrast: false,
  uiScale: 1,
  editorFontSize: 13,
  editorMinimap: true,
  editorWordWrap: false,
  editorAutosave: false,
  terminalFontSize: 12.5,
  terminalShell: '',
  defaultAgent: 'claude',
  defaultPermission: 'manual',
  automaticMemory: true,
  memoryBudget: 3000,
  memoryBlockedAgents: [],
  checkpoints: true,
  retentionDays: 0,
  customAgents: [],
  customProviders: [],
  executableOverrides: {},
  limitFallback: 'auto',
  switchWhenSlow: true,
  slowAfter: 90,
  teams: [],
  ruleSets: [],
  switchWhenBusy: true,
  disconnected: [],
  // Read in AI Studio for one free project in October 2026. Google may give another project other numbers.
  freeLimit: { on: true, flash: 20, lite: 500 },
  roles: [
    { id: 'planner', name: 'Planner', readOnly: true, instructions: 'Work out how to do the task and write a short plan with the files involved, the order of the steps and the risks. Do not edit anything.' },
    { id: 'builder', name: 'Builder', readOnly: false, instructions: 'Make the change that was asked for, in the smallest number of clear edits. Run the relevant tests before you finish.' },
    { id: 'reviewer', name: 'Reviewer', readOnly: true, instructions: 'Review the code for mistakes, security problems and missing cases. List findings with file and line, most serious first. Do not edit anything.' },
    { id: 'tester', name: 'Tester', readOnly: false, instructions: 'Write tests for the behaviour in question and run them. Report real failures instead of changing a test to make it pass.' },
    { id: 'documenter', name: 'Documenter', readOnly: false, instructions: 'Update the documentation so that it matches the code. Keep it short, and do not describe anything you have not checked in the code.' }
  ],
  mcpServers: [],
  permissionRules: { allow: [], block: [], folders: [] },
  bookmarks: [],
  embeddingModel: '',
  layout: { railOpen: true, sidebar: true, sidebarWidth: 264, intel: true, intelWidth: 288, bottom: false, bottomHeight: 240 }
}

export interface Handover {
  text: string
  fromAgent: AgentId
}

export interface StorageStats {
  dataDir: string
  databaseBytes: number
  checkpointBytes: number
  attachmentBytes: number
  conversations: number
  messages: number
  memories: number
  events: number
  encryptionAvailable: boolean
}

export interface TimelineQuery {
  projectId: string
  text?: string
  kind?: ActivityKind
  agentId?: AgentId
  status?: ActivityStatus
  since?: number
  before?: number
  limit?: number
}

export type ReadDocument = { kind: 'text'; text: string; note: string | null } | { kind: 'image'; mime: 'image/jpeg'; data: string }

export interface SpeechStatus {
  state: 'missing' | 'downloading' | 'ready'
  /** Bytes of the model. */
  received: number
  total: number
}

export interface ScreenSource {
  id: string
  name: string
  kind: 'screen' | 'window'
  /** Data URL. */
  preview: string
}

/** Main-to-renderer push events. */
export interface PushEvents {
  'message:upsert': Message
  'message:delta': { conversationId: string; messageId: string; text: string }
  'activity:upsert': ActivityEvent
  'conversation:upsert': Conversation
  'turn:state': { conversationId: string; running: boolean; startedAt: number | null }
  'turn:plan': { conversationId: string; steps: PlanStep[] }
  /** What the model is doing before any text or step arrives. */
  'turn:waiting': { conversationId: string; text: string }
  'turn:usage': { conversationId: string; usage: Usage }
  'turn:changes': { conversationId: string; changes: FileChange[] }
  'approval:request': ApprovalRequest
  'approval:resolved': { id: string }
  'agents:updated': AgentInfo[]
  'orchestra:run': OrchestraRun
  'settings:changed': Settings
  /** The conversation the activity window should show. */
  'activity:target': { conversationId: string }
  /** The person chose a file in the activity window. */
  'files:show': { path: string }
  'files:changed': { projectId: string; paths: string[] }
  'speech:status': SpeechStatus
  'local:pulls': Pull[]
  /** An agent's server is ready. */
  'preview:url': { conversationId: string; url: string }
  /** A page in the preview reported an error. */
  'preview:problem': { message: string; source: string; line: number }
  'terminal:data': { id: string; data: string }
  'terminal:exit': { id: string; exitCode: number }
  log: LogEntry
  notice: { level: 'info' | 'warn' | 'error' | 'success'; text: string }
  menu: { command: string }
}
export type PushEvent = keyof PushEvents

/** Sent when the person hands a task over and asks the next agent to carry on. */
export const CONTINUE_PROMPT = 'Continue this task from where the previous agent stopped.'
