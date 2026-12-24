import { create } from 'zustand'
import {
  DEFAULT_SETTINGS, type AgentInfo, type ApprovalRequest, type Conversation, type GitStatus, type LayoutState, type LogEntry, type Project, type Settings, type SpeechStatus
} from '@shared/types'
import type { IpcApi } from '@shared/ipc'
import { plainText } from '@shared/problems'
import { api, errorText, on } from '@/lib/api'
import { basename } from '@/lib/utils'
import { useDocs } from './docs'

export type PageId = 'home' | 'agents' | 'orchestra' | 'memory' | 'tasks' | 'timeline' | 'compare' | 'extensions' | 'settings'
export type Tab =
  | { id: string; type: 'page'; page: PageId }
  | { id: string; type: 'chat'; conversationId: string }
  | { id: string; type: 'file'; path: string }
  | { id: string; type: 'diff'; title: string; source: { change: string } | { git: string; staged: boolean } | { copy: string; path: string } }
  | { id: string; type: 'compare'; groupId: string }
  | { id: string; type: 'live'; conversationId: string }
  | { id: string; type: 'preview'; url: string }
export type SidebarView = 'files' | 'search' | 'conversations' | 'git'
export type BottomView = 'terminal' | 'problems' | 'processes' | 'logs'
export interface Notice {
  id: number
  level: 'info' | 'warn' | 'error' | 'success'
  text: string
  time: number
}
export interface Problem {
  path: string
  line: number
  message: string
  severity: 'error' | 'warning'
}

interface AppState {
  ready: boolean
  info: ReturnType<IpcApi['app:info']> | null
  settings: Settings
  projects: Project[]
  project: Project | null
  conversations: Conversation[]
  agents: AgentInfo[]
  approvals: ApprovalRequest[]
  git: GitStatus | null
  files: string[]
  tabs: Tab[]
  activeTab: string
  /** Shown beside the active tab. Never the same tab. */
  splitTab: string | null
  speech: SpeechStatus | null
  sidebarView: SidebarView
  bottomView: BottomView
  focusMode: boolean
  palette: null | 'commands' | 'files'
  toasts: Notice[]
  notices: Notice[]
  unread: number
  logs: LogEntry[]
  problems: Problem[]
  switching: { conversationId: string; agentId: string } | null

  /** The chat this folder returns to. */
  chatId: string | null
  boot(): Promise<void>
  setSettings(patch: Partial<Settings>): Promise<void>
  setLayout(patch: Partial<LayoutState>): void
  openProject(id: string): Promise<void>
  pickProject(): Promise<void>
  open(tab: Tab): void
  openPage(page: PageId): void
  openFile(path: string, line?: number): void
  openChat(conversationId: string): void
  openCompare(groupId: string): void
  /** Moves the active tab to the right-hand side, or joins the two sides again. */
  toggleSplit(): void
  closeTab(id: string): void
  newConversation(agentId?: string, draft?: string, role?: string): Promise<Conversation | null>
  /** Puts a request, or another agent, into this folder's chat, and starts a chat only when there is none. */
  continueChat(options: { text?: string; agentId?: string }): Promise<void>
  patchConversation(id: string, patch: Parameters<IpcApi['conversations:update']>[1]): Promise<void>
  deleteConversation(id: string): Promise<void>
  refreshGit(): Promise<void>
  notify(level: Notice['level'], text: string): void
  dismiss(id: number): void
}

let noticeId = 0
let layoutTimer: ReturnType<typeof setTimeout> | undefined
/** The project asked for last, which can take a while to open. */
let opening: string | null = null
const HOME: Tab = { id: 'page:home', type: 'page', page: 'home' }

const chatKey = (projectId: string): string => `chat:${projectId}`
const tabsKey = (projectId: string): string => `tabs:${projectId}`
function restoreTabs(projectId: string, conversations: Conversation[]): { tabs: Tab[] } {
  try {
    const saved = JSON.parse(localStorage.getItem(tabsKey(projectId)) ?? 'null') as { tabs: Tab[] } | null
    const tabs = saved?.tabs.filter((t) => (t.type === 'chat' || t.type === 'live' ? conversations.some((c) => c.id === t.conversationId) : t.type === 'compare' ? conversations.some((c) => c.groupId === t.groupId) : true)) ?? []
    if (tabs.length > 0) return { tabs }
  } catch {
    // Unreadable tab state is not worth reporting; start with the home page.
  }
  return { tabs: [HOME] }
}

/** The tabs a person sees. An agent's files and commands belong to their conversation and are not a tab of their own. */
export const inRow = (tabs: Tab[]): Tab[] => tabs.filter((t) => t.type !== 'live')

export const useApp = create<AppState>()((set, get) => ({
  ready: false,
  info: null,
  settings: DEFAULT_SETTINGS,
  projects: [],
  project: null,
  conversations: [],
  agents: [],
  approvals: [],
  git: null,
  files: [],
  tabs: [HOME],
  activeTab: HOME.id,
  splitTab: null,
  speech: null,
  sidebarView: 'files',
  bottomView: 'terminal',
  focusMode: false,
  palette: null,
  toasts: [],
  notices: [],
  unread: 0,
  logs: [],
  problems: [],
  switching: null,
  chatId: null,

  async boot() {
    const [info, settings, projects, agents, approvals, logs] = await Promise.all([
      api('app:info'), api('settings:get'), api('projects:list'), api('agents:list'), api('approvals:list'), api('logs:list')
    ])
    set({ info, settings, projects, agents, approvals, logs })
    const last = projects.find((p) => p.exists)
    // The system may be asking whether the folder can be opened. The window does not wait for the answer.
    if (last) await Promise.race([get().openProject(last.id), new Promise((r) => setTimeout(r, 1200))])
    set({ ready: true })
  },
  async setSettings(patch) {
    set({ settings: { ...get().settings, ...patch } })
    try {
      set({ settings: await api('settings:set', patch) })
    } catch (error) {
      set({ settings: await api('settings:get') })
      get().notify('error', errorText(error))
    }
  },
  setLayout(patch) {
    const layout = { ...get().settings.layout, ...patch }
    set({ settings: { ...get().settings, layout } })
    clearTimeout(layoutTimer)
    layoutTimer = setTimeout(() => void api('settings:set', { layout: get().settings.layout }), 300)
  },
  async openProject(id) {
    if (get().project?.id === id) return
    if (useDocs.getState().dirtyPaths().length > 0) {
      get().notify('warn', 'Save or close your unsaved files before switching projects.')
      return
    }
    opening = id
    try {
      const project = await api('projects:open', id)
      const conversations = await api('conversations:list', id)
      // Another project was chosen while this one waited.
      if (opening !== id) return
      useDocs.getState().reset()
      const chatId = [localStorage.getItem(chatKey(id)), ...conversations.filter((c) => !c.groupId).map((c) => c.id)].find((c) => conversations.some((x) => x.id === c)) ?? null
      const { tabs } = restoreTabs(id, conversations)
      const chat = chatId ? ({ id: `chat:${chatId}`, type: 'chat', conversationId: chatId } as const) : null
      set({
        project, conversations, chatId, git: null, files: [], problems: [], splitTab: null, projects: await api('projects:list'),
        tabs: chat && !tabs.some((t) => t.id === chat.id) ? [...tabs, chat] : tabs, activeTab: chat?.id ?? tabs[0]!.id
      })
      void get().refreshGit()
      void api('files:index', id).then((files) => { if (get().project?.id === id) set({ files }) }).catch(() => {})
    } catch (error) {
      get().notify('error', errorText(error))
    }
  },
  async pickProject() {
    try {
      const picked = await api('projects:pick')
      if (picked) await get().openProject(picked.id)
    } catch (error) {
      get().notify('error', errorText(error))
    }
  },
  open(tab) {
    const { tabs } = get()
    // At the end, so the tabs that are already there never move.
    if (!tabs.some((t) => t.id === tab.id)) set({ tabs: [...tabs, tab] })
    set({ activeTab: tab.id })
  },
  openPage: (page) => get().open({ id: `page:${page}`, type: 'page', page }),
  openFile(path, line) {
    if (line) useDocs.getState().revealLine(path, line)
    get().open({ id: `file:${path}`, type: 'file', path })
  },
  openChat: (conversationId) => get().open({ id: `chat:${conversationId}`, type: 'chat', conversationId }),
  openCompare: (groupId) => get().open({ id: `compare:${groupId}`, type: 'compare', groupId }),
  toggleSplit() {
    const { tabs, activeTab, splitTab } = get()
    if (splitTab) {
      set({ splitTab: null })
      return
    }
    const row = inRow(tabs)
    const at = row.findIndex((t) => t.id === activeTab)
    const left = row[at - 1] ?? row[at + 1] ?? (activeTab === HOME.id ? null : HOME)
    if (!left) {
      get().notify('info', 'Open something else first, then split the view.')
      return
    }
    set({ splitTab: activeTab, activeTab: left.id, ...(tabs.includes(left) ? {} : { tabs: [left, ...tabs] }) })
  },
  closeTab(id) {
    const { tabs, activeTab, splitTab } = get()
    const at = tabs.findIndex((t) => t.id === id)
    if (at < 0) return
    const tab = tabs[at]!
    if (tab.type === 'file') useDocs.getState().close(tab.path)
    const next = tabs.toSpliced(at, 1)
    if (inRow(next).length === 0) next.push(HOME)
    const row = inRow(next)
    const place = inRow(tabs).findIndex((t) => t.id === id)
    if (splitTab === id) set({ splitTab: null })
    set({ tabs: next, ...(activeTab === id ? { activeTab: row[Math.min(Math.max(place, 0), row.length - 1)]!.id } : {}) })
  },
  async newConversation(agentId, draft, role) {
    const { project, settings, agents } = get()
    if (!project) {
      get().notify('info', 'Open a project first.')
      return null
    }
    const wanted = agentId ?? settings.defaultAgent
    const agent = agents.some((a) => a.id === wanted) ? wanted : 'claude'
    // A chat that was opened and never used is taken again instead of leaving empty ones behind.
    const unused = !draft && !role && get().conversations.find((c) => c.title === 'New conversation' && !c.draft && !c.groupId && !c.workspace && !c.role && c.agentId === agent && c.createdAt === c.updatedAt)
    if (unused) {
      get().openChat(unused.id)
      return unused
    }
    try {
      let conversation = await api('conversations:create', project.id, agent)
      if (draft || role) conversation = await api('conversations:update', conversation.id, { ...(draft ? { draft } : {}), ...(role ? { role } : {}) })
      set({ conversations: [conversation, ...get().conversations.filter((c) => c.id !== conversation.id)] })
      get().openChat(conversation.id)
      return conversation
    } catch (error) {
      get().notify('error', errorText(error))
      return null
    }
  },
  async continueChat({ text, agentId }) {
    const chat = get().conversations.find((c) => c.id === get().chatId)
    if (!chat) {
      await get().newConversation(agentId, text)
      return
    }
    get().openChat(chat.id)
    if (agentId && agentId !== chat.agentId) set({ switching: { conversationId: chat.id, agentId } })
    // The message box may only appear with the next frame.
    if (text) setTimeout(() => window.dispatchEvent(new CustomEvent('linkit:draft', { detail: { id: chat.id, text } })), 60)
  },
  async patchConversation(id, patch) {
    try {
      const next = await api('conversations:update', id, patch)
      set({ conversations: get().conversations.map((c) => (c.id === id ? next : c)) })
    } catch (error) {
      get().notify('error', errorText(error))
    }
  },
  async deleteConversation(id) {
    try {
      await api('conversations:delete', id)
      get().closeTab(`live:${id}`)
      get().closeTab(`chat:${id}`)
      set({ conversations: get().conversations.filter((c) => c.id !== id) })
    } catch (error) {
      get().notify('error', errorText(error))
    }
  },
  async refreshGit() {
    const { project } = get()
    if (!project) return
    const git = await api('git:status', project.id).catch(() => null)
    if (get().project?.id === project.id) set({ git })
  },
  notify(level, text) {
    const notice: Notice = { id: ++noticeId, level, text, time: Date.now() }
    set({ toasts: [...get().toasts.slice(-3), notice], notices: [notice, ...get().notices].slice(0, 60), unread: get().unread + 1 })
    setTimeout(() => get().dismiss(notice.id), level === 'error' ? 9000 : 5000)
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) })
}))

useApp.subscribe((s, prev) => {
  // Choosing the tab on the right swaps the two sides, so both stay in view.
  if (s.splitTab && s.splitTab === s.activeTab) {
    const other = prev.activeTab
    useApp.setState({ splitTab: other !== s.activeTab && s.tabs.some((t) => t.id === other) ? other : null })
    return
  }
  if (s.project && s.ready && (s.tabs !== prev.tabs || s.activeTab !== prev.activeTab) && s.project === prev.project) {
    localStorage.setItem(tabsKey(s.project.id), JSON.stringify({ tabs: s.tabs }))
    const shown = s.tabs.find((t) => t.id === s.activeTab)
    if (shown?.type === 'chat' && shown.conversationId !== s.chatId && !s.conversations.find((c) => c.id === shown.conversationId)?.groupId) {
      localStorage.setItem(chatKey(s.project.id), shown.conversationId)
      useApp.setState({ chatId: shown.conversationId })
    }
  }
})

let gitTimer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<(paths: string[]) => void>()
/** Lets the file tree refresh the folders that changed. */
export const onFilesChanged = (fn: (paths: string[]) => void): (() => void) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function subscribeToMain(): void {
  const { getState: get, setState: set } = useApp
  on('agents:updated', (agents) => set({ agents }))
  on('settings:changed', (settings) => set({ settings }))
  on('speech:status', (speech) => set({ speech }))
  on('approval:request', (request) => {
    set({ approvals: [...get().approvals, request] })
    const active = get().tabs.find((t) => t.id === get().activeTab)
    if (active?.type !== 'chat' || active.conversationId !== request.conversationId) get().notify('warn', `Waiting for your approval: ${request.title}`)
  })
  on('approval:resolved', ({ id }) => set({ approvals: get().approvals.filter((a) => a.id !== id) }))
  on('conversation:upsert', (c) => {
    if (c.projectId === get().project?.id) set({ conversations: [c, ...get().conversations.filter((x) => x.id !== c.id)] })
  })
  on('notice', ({ level, text }) => get().notify(level, level === 'error' ? plainText(text) : text))
  on('log', (entry) => set({ logs: [...get().logs.slice(-999), entry] }))
  on('files:changed', ({ projectId, paths }) => {
    if (projectId !== get().project?.id) return
    useDocs.getState().externalChange(paths)
    for (const fn of listeners) fn(paths)
    clearTimeout(gitTimer)
    gitTimer = setTimeout(() => {
      void get().refreshGit()
      void api('files:index', projectId).then((files) => { if (get().project?.id === projectId) set({ files }) }).catch(() => {})
    }, 400)
  })
}

export const useActiveTab = (): Tab | undefined => useApp((s) => s.tabs.find((t) => t.id === s.activeTab))
export function useActiveConversation(): Conversation | null {
  return useApp((s) => {
    const tab = s.tabs.find((t) => t.id === s.activeTab)
    return s.conversations.find((c) => c.id === (tab?.type === 'chat' ? tab.conversationId : s.chatId)) ?? null
  })
}
/** The agent whose identity the interface currently wears. */
export const selectActiveAgent = (s: AppState): string => {
  const tab = s.tabs.find((t) => t.id === s.activeTab)
  // On a page or a file, the agent named is still the one in the folder's chat.
  const c = s.conversations.find((x) => x.id === (tab?.type === 'chat' ? tab.conversationId : s.chatId))
  return c?.agentId ?? s.settings.defaultAgent
}
export const tabTitle = (tab: Tab, conversations: Conversation[]): string => {
  if (tab.type === 'chat') return conversations.find((c) => c.id === tab.conversationId)?.title ?? 'Conversation'
  if (tab.type === 'file') return basename(tab.path)
  if (tab.type === 'diff') return tab.title
  if (tab.type === 'preview') return 'Web preview'
  if (tab.type === 'live') return 'Files and commands'
  if (tab.type === 'compare') return `Compare: ${conversations.find((c) => c.groupId === tab.groupId)?.title ?? 'deleted'}`
  return { home: 'Home', agents: 'Agents', orchestra: 'Orchestra', memory: 'Shared memory', tasks: 'Tasks', timeline: 'History', compare: 'Compare agents', extensions: 'Extensions', settings: 'Settings' }[tab.page]
}
