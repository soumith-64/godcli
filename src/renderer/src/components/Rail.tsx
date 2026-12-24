import { Blocks, Bot, Brain, Columns3, Files, GitCompare, History, House, ListTodo, MessagesSquare, Search, Settings } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { useApp, type PageId, type SidebarView } from '@/state/app'
import { Tip } from './ui'

const VIEWS: [SidebarView, string, ReactNode][] = [
  ['files', 'Files', <Files size={18} key="f" />], ['search', 'Search', <Search size={18} key="s" />],
  ['conversations', 'Conversations', <MessagesSquare size={18} key="c" />], ['git', 'Source control', <GitCompare size={18} key="g" />]
]
const PAGES: [PageId, string, ReactNode][] = [
  ['agents', 'Agents', <Bot size={18} key="a" />], ['memory', 'Shared memory', <Brain size={18} key="m" />],
  ['tasks', 'Tasks', <ListTodo size={18} key="t" />], ['compare', 'Compare agents', <Columns3 size={18} key="o" />], ['timeline', 'History', <History size={18} key="h" />],
  ['extensions', 'Extensions', <Blocks size={18} key="e" />]
]

export function Rail() {
  const view = useApp((s) => (s.settings.layout.sidebar ? s.sidebarView : null))
  const active = useApp((s) => s.activeTab)
  const changes = useApp((s) => new Set(s.git?.files.map((f) => f.path)).size)
  const waiting = useApp((s) => s.approvals.length)
  const show = (next: SidebarView): void => {
    const { sidebarView, settings, setLayout } = useApp.getState()
    const isOpen = settings.layout.sidebar && sidebarView === next
    useApp.setState({ sidebarView: next })
    setLayout({ sidebar: !isOpen })
  }
  const item = (label: string, icon: ReactNode, on: boolean, onClick: () => void, badge = 0) => (
    <Tip key={label} label={label} side="right">
      <button type="button" aria-label={badge ? `${label}, ${badge}` : label} aria-pressed={on} onClick={onClick} className={cn('relative grid size-9 place-items-center rounded-lg text-text-3 transition-colors hover:text-text', on && 'bg-primary/16 text-accent-text hover:text-accent-text')}>
        {icon}
        {badge > 0 && <span className="absolute top-0.5 right-0.5 min-w-3.5 rounded-full bg-primary px-1 text-center text-[9px] leading-3.5 font-semibold text-on-primary tabular-nums">{badge > 99 ? '99+' : badge}</span>}
      </button>
    </Tip>
  )
  const page = (id: PageId, label: string, icon: ReactNode) => item(label, icon, active === `page:${id}`, () => useApp.getState().openPage(id))
  return (
    <nav aria-label="Main" className="flex w-12 shrink-0 flex-col items-center gap-1 py-1">
      {page('home', 'Home', <House size={18} />)}
      {VIEWS.map(([id, label, icon]) => item(label, icon, view === id, () => show(id), id === 'git' ? changes : id === 'conversations' ? waiting : 0))}
      <span className="my-1 h-px w-5 bg-line" />
      {PAGES.map(([id, label, icon]) => page(id, label, icon))}
      <span className="flex-1" />
      {page('settings', 'Settings', <Settings size={18} />)}
    </nav>
  )
}
