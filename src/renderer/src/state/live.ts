import type { ActivityEvent } from '@shared/types'
import { useApp } from './app'

/** Steps with something to look at while they happen. */
export const isLiveStep = (e: ActivityEvent): boolean => e.kind === 'command' || (e.kind === 'edit' && e.detail.change !== undefined)
export const liveTab = (conversationId: string) => ({ id: `live:${conversationId}`, type: 'live', conversationId }) as const

/** Below this the two sides would be too narrow to read. */
const ROOM = 680
/** Closing the view means it stays closed for that conversation, until the person opens it again. */
const closed = new Set<string>()

/** Shows an agent's files and commands beside its conversation, when that conversation is the one being looked at. */
export function follow(e: ActivityEvent): void {
  const { settings, tabs, activeTab, splitTab, focusMode } = useApp.getState()
  if (!e.conversationId || e.status !== 'running' || !isLiveStep(e) || !settings.followAgent || focusMode || splitTab || closed.has(e.conversationId)) return
  if (activeTab !== `chat:${e.conversationId}` || (document.querySelector('main')?.clientWidth ?? 0) < ROOM) return
  showLive(e.conversationId, tabs.some((t) => t.id === `live:${e.conversationId}`))
}
export function showLive(conversationId: string, exists = useApp.getState().tabs.some((t) => t.id === `live:${conversationId}`)): void {
  const { tabs } = useApp.getState()
  const tab = liveTab(conversationId)
  const at = tabs.findIndex((t) => t.id === `chat:${conversationId}`)
  closed.delete(conversationId)
  useApp.setState({ activeTab: `chat:${conversationId}`, splitTab: tab.id, ...(exists ? {} : { tabs: tabs.toSpliced(at + 1, 0, tab) }) })
}

/** Views put aside because the person went to another tab; they come back with their conversation. */
const aside = new Set<string>()
useApp.subscribe((s, prev) => {
  if (s.project !== prev.project) return
  if (s.splitTab?.startsWith('live:')) {
    const id = s.splitTab.slice(5)
    if (s.activeTab === `chat:${id}`) return
    aside.add(id)
    useApp.setState({ splitTab: null })
  } else if (prev.splitTab?.startsWith('live:') && s.splitTab !== prev.splitTab) {
    const id = prev.splitTab.slice(5)
    if (!aside.has(id) && !s.splitTab) closed.add(id)
  } else if (s.activeTab !== prev.activeTab && !s.splitTab && s.activeTab.startsWith('chat:')) {
    const id = s.activeTab.slice(5)
    if (aside.delete(id) && s.tabs.some((t) => t.id === `live:${id}`)) useApp.setState({ splitTab: `live:${id}` })
  }
})
