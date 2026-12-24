import { create } from 'zustand'
import { fileUrl } from '@shared/preview'
import type { ActivityEvent } from '@shared/types'
import { on } from '@/lib/api'
import { onFilesChanged, useApp } from './app'

export interface PageProblem { message: string; source: string; line: number }
interface PreviewState {
  /** Goes up by one to load the page again. */
  round: number
  problems: PageProblem[]
  reload(): void
}
export const usePreview = create<PreviewState>()((set, get) => ({
  round: 0,
  problems: [],
  reload: () => set({ round: get().round + 1, problems: [] })
}))

const ROOM = 680
export const isPage = (path: string): boolean => /\.html?$/i.test(path)
const current = (): string => {
  const tab = useApp.getState().tabs.find((t) => t.id === 'preview')
  return tab?.type === 'preview' ? tab.url : ''
}

/** Shows a page beside the active tab when there is room, or in its place. Without a page it opens the last one. */
export function openPreview(url = current()): void {
  const { tabs, activeTab, project, notify } = useApp.getState()
  if (!project) {
    notify('info', 'Open a project first.')
    return
  }
  if (url === current()) usePreview.getState().reload()
  else usePreview.setState({ problems: [] })
  const tab = { id: 'preview', type: 'preview', url } as const
  const at = tabs.findIndex((t) => t.id === 'preview')
  const next = at < 0 ? tabs.toSpliced(tabs.findIndex((t) => t.id === activeTab) + 1, 0, tab) : tabs.with(at, tab)
  const beside = activeTab !== 'preview' && (document.querySelector('main')?.clientWidth ?? 0) >= ROOM
  useApp.setState({ tabs: next, focusMode: false, ...(beside ? { splitTab: 'preview' } : { activeTab: 'preview' }) })
}
export const previewFile = (path: string): void => {
  const { project } = useApp.getState()
  if (project) openPreview(fileUrl(project.id, path))
}

const watching = (conversationId: string): boolean => {
  const { settings, activeTab, conversations } = useApp.getState()
  return settings.followAgent && activeTab === `chat:${conversationId}` && conversations.find((c) => c.id === conversationId)?.workspace == null
}
/** When an agent has finished a web page, shows it to the person who is following that conversation. */
export function previewAfter(conversationId: string, events: ActivityEvent[]): void {
  const turn = events.at(-1)?.turnId
  const pages = events.filter((e) => e.turnId === turn && e.kind === 'edit' && e.status === 'done').flatMap((e) => e.detail.files ?? []).filter(isPage)
  if (current().startsWith('http:')) {
    // Not every server tells its pages to load again.
    if (events.some((e) => e.turnId === turn && e.kind === 'edit' && e.status === 'done')) usePreview.getState().reload()
    return
  }
  if (pages.length === 0 || !watching(conversationId)) return
  previewFile(pages.findLast((p) => /(^|\/)index\.html?$/i.test(p)) ?? pages.at(-1)!)
}

export function subscribeToPreview(): void {
  on('preview:url', ({ conversationId, url }) => {
    if (watching(conversationId)) openPreview(url)
    else useApp.getState().notify('info', `A web server is ready at ${url}. Open it from Running, in the bottom panel.`)
  })
  on('preview:problem', (p) => {
    const { problems } = usePreview.getState()
    if (problems.length < 20 && !problems.some((x) => x.message === p.message && x.line === p.line)) usePreview.setState({ problems: [...problems, p] })
  })
  // Project files are read again when they change. A local server does this for its own pages.
  onFilesChanged((paths) => {
    if (current().startsWith('preview:') && paths.some((p) => /\.(html?|css|m?js|json|svg|png|jpe?g|webp|gif|wasm)$/i.test(p) && !p.startsWith('.neurodesk/'))) usePreview.getState().reload()
  })
}
