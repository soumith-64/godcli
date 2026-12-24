import { Blocks, Bot, Brain, ChevronsLeft, ChevronsRight, Columns3, Files, GitCompare, Globe, History, House, ListTodo, MessagesSquare, Music4, Search, Settings, SquareTerminal } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { useApp, type PageId, type SidebarView } from '@/state/app'
import { openPreview } from '@/state/preview'
import { Tip } from './ui'

const VIEWS: [SidebarView, string, ReactNode][] = [
  ['files', 'Files', <Files size={18} key="f" />], ['search', 'Search', <Search size={18} key="s" />],
  ['conversations', 'Conversations', <MessagesSquare size={18} key="c" />], ['git', 'Source control', <GitCompare size={18} key="g" />]
]
const PAGES: [PageId, string, ReactNode][] = [
  ['agents', 'Agents', <Bot size={18} key="a" />],
  ['tasks', 'Tasks', <ListTodo size={18} key="t" />], ['compare', 'Compare agents', <Columns3 size={18} key="o" />], ['timeline', 'History', <History size={18} key="h" />],
  ['extensions', 'Extensions', <Blocks size={18} key="e" />]
]

export function Rail() {
  const open = useApp((s) => s.settings.layout.railOpen)
  const view = useApp((s) => (s.settings.layout.sidebar ? s.sidebarView : null))
  const active = useApp((s) => s.activeTab)
  const changes = useApp((s) => new Set(s.git?.files.map((f) => f.path)).size)
  const waiting = useApp((s) => s.approvals.length)
  const preview = useApp((s) => s.activeTab === 'preview' || s.splitTab === 'preview')
  const terminal = useApp((s) => s.settings.layout.bottom && s.bottomView === 'terminal')
  const show = (next: SidebarView): void => {
    const { sidebarView, settings, setLayout } = useApp.getState()
    const isOpen = settings.layout.sidebar && sidebarView === next
    useApp.setState({ sidebarView: next })
    setLayout({ sidebar: !isOpen })
  }
  const item = (label: string, icon: ReactNode, on: boolean, onClick: () => void, badge = 0) => {
    const button = (
      <button key={label} type="button" aria-label={open ? undefined : badge ? `${label}, ${badge}` : label} aria-pressed={on} onClick={onClick} className={cn('relative flex h-9 shrink-0 items-center rounded-lg transition-colors hover:text-text', open ? 'w-full gap-2.5 px-2.5 text-text-2' : 'w-9 justify-center text-text-3', on && 'bg-primary/16 text-accent-text hover:text-accent-text')}>
        {icon}
        {open && <span className="flex-1 truncate text-left">{label}</span>}
        {badge > 0 && <span className={cn('min-w-3.5 rounded-full bg-primary px-1 text-center text-[9px] leading-3.5 font-semibold text-on-primary tabular-nums', !open && 'absolute top-0.5 right-0.5')}>{badge > 99 ? '99+' : badge}</span>}
      </button>
    )
    return open ? button : <Tip key={label} label={label} side="right">{button}</Tip>
  }
  const page = (id: PageId, label: string, icon: ReactNode) => item(label, icon, active === `page:${id}`, () => useApp.getState().openPage(id))
  return (
    <nav aria-label="Main" className={cn('flex shrink-0 flex-col items-center gap-1 overflow-y-auto py-1 [scrollbar-width:none]', open ? 'w-44 px-1.5' : 'w-12')}>
      {page('home', 'Home', <House size={18} />)}
      {page('memory', 'Shared memory', <Brain size={18} />)}
      {page('orchestra', 'Orchestra', <Music4 size={18} />)}
      {VIEWS.map(([id, label, icon]) => item(label, icon, view === id, () => show(id), id === 'git' ? changes : id === 'conversations' ? waiting : 0))}
      {item('Web preview', <Globe size={18} />, preview, () => openPreview())}
      {item('Terminal', <SquareTerminal size={18} />, terminal, () => {
        useApp.setState({ bottomView: 'terminal' })
        useApp.getState().setLayout({ bottom: !terminal })
      })}
      <span className={cn('my-1 h-px shrink-0 bg-line', open ? 'w-full' : 'w-5')} />
      {PAGES.map(([id, label, icon]) => page(id, label, icon))}
      <span className="flex-1" />
      {page('settings', 'Settings', <Settings size={18} />)}
      {item(open ? 'Hide names' : 'Show names', open ? <ChevronsLeft size={18} /> : <ChevronsRight size={18} />, false, () => useApp.getState().setLayout({ railOpen: !open }))}
    </nav>
  )
}
