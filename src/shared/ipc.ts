import type {
  ActivityEvent, AgentId, AgentInfo, ApplyResult, ApprovalDecision, ApprovalRequest, Conversation, CopyChange, DiffContent, FileChange,
  FileContent, FileEntry, GitCommit, GitStatus, Handover, LocalState, LogEntry, Memory, MemoryInput, MemoryPatch, Message,
  OrchestraRun, PendingAttachment, PermissionProfile, Project, PushEvent, PushEvents, ReadDocument, RevertResult, RunningProcess, SaveResult, ScreenSource, SearchHit, Settings,
  SpeechStatus, StorageStats, Task, TerminalInfo, TimelineQuery
} from './types'

/** Every renderer-to-main call. The preload allowlist and the main validators are both keyed by this map. */
export interface IpcApi {
  'app:info': () => { version: string; platform: string; electron: string; chrome: string; node: string; locale: string; timeZone: string }
  'app:openExternal': (url: string) => void
  'settings:get': () => Settings
  'settings:set': (patch: Partial<Settings>) => Settings
  'settings:reset': () => Settings

  'projects:list': () => Project[]
  'projects:pick': () => Project | null
  'projects:create': (name: string) => Project | null
  'projects:open': (id: string) => Project
  'projects:remove': (id: string) => void

  'files:list': (projectId: string, dir: string) => FileEntry[]
  'files:read': (projectId: string, path: string) => FileContent
  'files:save': (projectId: string, path: string, content: string, expectedMtime: number | null) => SaveResult
  'files:create': (projectId: string, path: string, isDir: boolean) => void
  'files:rename': (projectId: string, from: string, to: string) => void
  'files:duplicate': (projectId: string, path: string) => string
  'files:trash': (projectId: string, path: string) => void
  'files:reveal': (projectId: string, path: string) => void
  'files:index': (projectId: string) => string[]
  'files:search': (projectId: string, query: string) => SearchHit[]

  'conversations:list': (projectId: string) => Conversation[]
  'conversations:get': (id: string) => Conversation
  'conversations:create': (projectId: string, agentId: AgentId) => Conversation
  'conversations:update': (id: string, patch: { title?: string; model?: string | null; effort?: string | null; permission?: PermissionProfile; draft?: string; role?: string | null }) => Conversation
  'conversations:delete': (id: string) => void
  'conversations:messages': (id: string, before: number | null) => Message[]
  'conversations:activity': (id: string) => ActivityEvent[]
  'conversations:changes': (id: string) => FileChange[]
  'conversations:attachment': (attachmentId: string) => string | null

  'conversations:isolate': (id: string) => Conversation
  /** `model` is null for the agent's own choice. */
  'conversations:compare': (projectId: string, prompt: string, entries: { agentId: AgentId; model: string | null }[]) => Conversation[]
  'copy:changes': (conversationId: string) => CopyChange[]
  'copy:diff': (conversationId: string, path: string) => DiffContent
  'copy:apply': (conversationId: string, skipConflicts: boolean) => ApplyResult

  'agent:send': (conversationId: string, text: string, attachments: PendingAttachment[]) => void
  'agent:interrupt': (conversationId: string) => void
  'agent:running': () => string[]
  'agents:list': () => AgentInfo[]
  /** Opens the window that shows what an agent is doing, or points it at another conversation. */
  'activity:open': (conversationId: string) => void
  /** The same, but only when the window is already open. */
  'activity:follow': (conversationId: string) => void
  'activity:pin': (onTop: boolean) => void
  /** Shows a file in the main window. */
  'activity:file': (path: string) => void
  'orchestra:runs': (projectId: string) => OrchestraRun[]
  'orchestra:start': (projectId: string, teamId: string, task: string, permission: PermissionProfile) => OrchestraRun
  'orchestra:stop': (runId: string) => void
  /** Carries on with the steps that are not done. */
  'orchestra:resume': (runId: string, projectId: string) => void
  'agents:refresh': () => AgentInfo[]
  'agents:connect': (id: AgentId) => AgentInfo[]
  'agents:disconnect': (id: AgentId) => AgentInfo[]
  /** Watches for an agent the person is installing or signing in to, and connects it when it is ready. */
  'agents:expect': (id: AgentId) => void
  'local:state': () => LocalState
  'local:pull': (model: string) => void
  'local:cancel': (model: string) => void
  'local:remove': (model: string) => void
  'agents:login': (id: AgentId) => { url: string | null; command: string | null }
  'agents:setApiKey': (id: AgentId, key: string | null) => AgentInfo[]
  'agents:handover': (conversationId: string) => Handover
  'agents:switch': (conversationId: string, agentId: AgentId, handover: string) => Conversation

  'approvals:list': () => ApprovalRequest[]
  'approvals:resolve': (id: string, decision: ApprovalDecision) => void

  'changes:diff': (changeId: string) => DiffContent
  'changes:revert': (changeId: string, force: boolean) => RevertResult

  'memory:list': (projectId: string, query: string, includeArchived: boolean) => Memory[]
  'memory:create': (projectId: string, input: MemoryInput) => Memory
  'memory:update': (projectId: string, id: string, patch: MemoryPatch) => Memory
  'memory:delete': (projectId: string, id: string) => void
  'memory:export': (projectId: string) => boolean
  'memory:import': (projectId: string) => number

  'memory:importInstructions': (projectId: string) => { files: string[]; added: number; updated: number }
  'memory:similar': (projectId: string, input: Pick<MemoryInput, 'title' | 'content'>) => Memory[]

  'mcp:secrets': () => string[]
  'mcp:setSecret': (serverId: string, name: string, value: string | null) => string[]
  'mcp:test': (serverId: string) => string[]

  'documents:read': (name: string, data: Uint8Array) => ReadDocument
  'images:text': (data: string) => string
  'screen:sources': () => ScreenSource[]
  'screen:capture': (id: string) => string
  'speech:status': () => SpeechStatus
  'speech:install': () => SpeechStatus
  'speech:remove': () => SpeechStatus
  'speech:arm': () => boolean
  'speech:transcribe': (samples: Float32Array) => string

  'processes:list': () => RunningProcess[]
  'processes:stop': (kind: RunningProcess['kind'], id: string) => void

  'tasks:list': (projectId: string) => Task[]
  'tasks:create': (projectId: string, input: Pick<Task, 'title' | 'description' | 'priority'>) => Task
  'tasks:update': (id: string, patch: Partial<Pick<Task, 'title' | 'description' | 'priority' | 'status' | 'agentId' | 'conversationId'>>) => Task
  'tasks:delete': (id: string) => void

  'timeline:query': (query: TimelineQuery) => ActivityEvent[]

  'git:status': (projectId: string) => GitStatus
  'git:stage': (projectId: string, paths: string[], staged: boolean) => void
  'git:commit': (projectId: string, message: string) => void
  'git:log': (projectId: string) => GitCommit[]
  'git:branches': (projectId: string) => string[]
  'git:checkout': (projectId: string, branch: string, create: boolean) => void
  'git:diff': (projectId: string, path: string, staged: boolean) => DiffContent
  'git:sync': (projectId: string, action: 'fetch' | 'pull' | 'push') => string
  'git:init': (projectId: string) => void

  /** Opens the previewed page in the person's own browser. */
  'preview:external': (projectId: string, url: string) => void

  'terminal:create': (projectId: string | null, cols: number, rows: number) => TerminalInfo
  'terminal:write': (id: string, data: string) => void
  'terminal:resize': (id: string, cols: number, rows: number) => void
  'terminal:kill': (id: string) => void

  'logs:list': () => LogEntry[]
  'privacy:stats': () => StorageStats
  'privacy:clear': (what: 'conversations' | 'memories' | 'attachments' | 'checkpoints') => void
  'privacy:export': () => boolean
}

export type Channel = keyof IpcApi

/** Runtime allowlist. `satisfies` plus the exhaustiveness check below keep it in step with IpcApi. */
export const CHANNELS = [
  'app:info', 'app:openExternal', 'settings:get', 'settings:set', 'settings:reset',
  'projects:list', 'projects:pick', 'projects:create', 'projects:open', 'projects:remove',
  'files:list', 'files:read', 'files:save', 'files:create', 'files:rename', 'files:duplicate', 'files:trash',
  'files:reveal', 'files:index', 'files:search',
  'conversations:list', 'conversations:get', 'conversations:create', 'conversations:update', 'conversations:delete',
  'conversations:messages', 'conversations:activity', 'conversations:changes', 'conversations:attachment',
  'conversations:isolate', 'conversations:compare', 'copy:changes', 'copy:diff', 'copy:apply',
  'activity:open', 'activity:follow', 'activity:pin', 'activity:file', 'orchestra:runs', 'orchestra:start', 'orchestra:stop', 'orchestra:resume',
  'agent:send', 'agent:interrupt', 'agent:running', 'agents:list', 'agents:refresh', 'agents:connect',
  'agents:disconnect', 'agents:login', 'agents:expect', 'local:state', 'local:pull', 'local:cancel', 'local:remove', 'agents:setApiKey', 'agents:handover', 'agents:switch',
  'approvals:list', 'approvals:resolve', 'changes:diff', 'changes:revert',
  'memory:list', 'memory:create', 'memory:update', 'memory:delete', 'memory:export', 'memory:import', 'memory:importInstructions', 'memory:similar',
  'mcp:secrets', 'mcp:setSecret', 'mcp:test', 'documents:read', 'images:text', 'screen:sources', 'screen:capture',
  'speech:status', 'speech:install', 'speech:remove', 'speech:arm', 'speech:transcribe', 'processes:list', 'processes:stop',
  'tasks:list', 'tasks:create', 'tasks:update', 'tasks:delete', 'timeline:query',
  'git:status', 'git:stage', 'git:commit', 'git:log', 'git:branches', 'git:checkout', 'git:diff', 'git:sync', 'git:init',
  'preview:external', 'terminal:create', 'terminal:write', 'terminal:resize', 'terminal:kill',
  'logs:list', 'privacy:stats', 'privacy:clear', 'privacy:export'
] as const satisfies readonly Channel[]

type Missing = Exclude<Channel, (typeof CHANNELS)[number]>
const _exhaustive: Missing extends never ? true : Missing = true
void _exhaustive

export const PUSH_CHANNELS = [
  'message:upsert', 'message:delta', 'activity:upsert', 'conversation:upsert', 'turn:state', 'turn:plan', 'turn:waiting', 'turn:usage',
  'turn:changes', 'speech:status', 'approval:request', 'approval:resolved', 'agents:updated', 'orchestra:run', 'settings:changed', 'activity:target', 'files:show', 'files:changed', 'local:pulls', 'preview:url', 'preview:problem', 'terminal:data',
  'terminal:exit', 'log', 'notice', 'menu'
] as const satisfies readonly PushEvent[]

export interface Bridge {
  invoke<C extends Channel>(channel: C, ...args: Parameters<IpcApi[C]>): Promise<ReturnType<IpcApi[C]>>
  on<E extends PushEvent>(event: E, listener: (payload: PushEvents[E]) => void): () => void
}
