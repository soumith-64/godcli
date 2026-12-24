import { Plus, X } from 'lucide-react'
import { MotionConfig } from 'motion/react'
import { Component, lazy, Suspense, useEffect, useRef, type ErrorInfo, type ReactNode } from 'react'
import { Bottom } from '@/components/Bottom'
import { Environment } from '@/components/Environment'
import { Intel } from '@/components/Intel'
import { AgentGlyph, FileGlyph, Logo } from '@/components/marks'
import { Palette } from '@/components/Palette'
import { Rail } from '@/components/Rail'
import { Sidebar } from '@/components/Sidebar'
import { Splitter } from '@/components/Splitter'
import { SwitchDialog } from '@/components/SwitchDialog'
import { TitleBar } from '@/components/TitleBar'
import { Toasts } from '@/components/Toasts'
import { Button, ConfirmProvider, IconButton, TipProvider, useConfirm } from '@/components/ui'
import { on } from '@/lib/api'
import { closing, runCommand } from '@/lib/commands'
import { useApplyTheme, useReducedMotion } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { tabTitle, useActiveTab, useApp, type Tab } from '@/state/app'
import { isDirty, useDocs } from '@/state/docs'
import Chat from '@/features/Chat'
import Home from '@/features/Home'

const Editor = lazy(() => import('@/features/Editor'))
const Diff = lazy(() => import('@/features/Diff'))
const Onboarding = lazy(() => import('@/features/Onboarding'))
const PAGES = { home: Home, agents: lazy(() => import('@/features/Agents')), memory: lazy(() => import('@/features/Memory')), tasks: lazy(() => import('@/features/Tasks')), timeline: lazy(() => import('@/features/Timeline')), settings: lazy(() => import('@/features/Settings')) }

class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null }
  static getDerivedStateFromError = (error: Error) => ({ error })
  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(error, info.componentStack)
  }
  override render(): ReactNode {
    if (!this.state.error) return this.props.children
    return (
      <div role="alert" className="grid h-full place-items-center p-8 text-center"><div><p className="font-semibold">This view ran into a problem</p><p className="selectable mt-1 max-w-md text-text-2">{this.state.error.message}</p><Button className="mt-4" onClick={() => this.setState({ error: null })}>Try again</Button></div></div>
    )
  }
}

/** Catches anything outside the panels' own boundaries, so a fault never leaves a blank window. */
export default function App() {
  return <Boundary><Root /></Boundary>
}

function Root() {
  useApplyTheme()
  const ready = useApp((s) => s.ready)
  const onboarded = useApp((s) => s.settings.onboarded)
  const reduced = useReducedMotion()
  useEffect(() => { void useApp.getState().boot() }, [])
  useEffect(() => on('menu', ({ command }) => runCommand(command)), [])
  return (
    <MotionConfig reducedMotion={reduced ? 'always' : 'never'}>
      <TipProvider delayDuration={450}>
        <ConfirmProvider>
          <Environment />
          {!ready ? <div role="status" aria-label="Loading" className="drag grid h-full place-items-center"><Logo size={44} className="animate-breathe" /></div> : onboarded ? <Shell /> : <Suspense><Onboarding /></Suspense>}
          <Toasts />
        </ConfirmProvider>
      </TipProvider>
    </MotionConfig>
  )
}

function Shell() {
  const layout = useApp((s) => s.settings.layout)
  const focus = useApp((s) => s.focusMode)
  const confirm = useConfirm()
  closing.request = (id) => {
    const tab = useApp.getState().tabs.find((t) => t.id === id)
    if (tab?.type !== 'file' || !isDirty(useDocs.getState().docs[tab.path])) {
      useApp.getState().closeTab(id)
      return
    }
    void confirm({ title: `Close ${tab.path} without saving?`, body: 'Your unsaved changes will be lost.', action: 'Close without saving', danger: true }).then((yes) => { if (yes) useApp.getState().closeTab(id) })
  }
  // Closing the window must not lose edits; the browser prompt is not styled, but it cannot be bypassed.
  useEffect(() => {
    const guard = (e: BeforeUnloadEvent): void => { if (useDocs.getState().dirtyPaths().length > 0) e.preventDefault() }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [])
  return (
    <div className="flex h-full flex-col">
      <TitleBar />
      <div className={cn('flex min-h-0 flex-1 pb-1.5', focus ? 'px-1.5' : 'pr-1.5')}>
        {!focus && <Rail />}
        {!focus && layout.sidebar && <><aside aria-label="Side panel" className="pane flex shrink-0 flex-col" style={{ width: layout.sidebarWidth }}><Boundary><Sidebar /></Boundary></aside><Splitter target="sidebarWidth" label="Resize side panel" /></>}
        <div className="flex min-w-0 flex-1 flex-col">
          <main className="pane flex min-h-0 flex-1 flex-col"><Tabs /><div className="min-h-0 flex-1"><Content /></div></main>
          {!focus && layout.bottom && <><Splitter target="bottomHeight" label="Resize bottom panel" /><section aria-label="Bottom panel" className="pane shrink-0" style={{ height: layout.bottomHeight }}><Boundary><Bottom /></Boundary></section></>}
        </div>
        {!focus && layout.intel && <><Splitter target="intelWidth" label="Resize agent panel" /><aside aria-label="Agent panel" className="pane shrink-0" style={{ width: layout.intelWidth }}><Boundary><Intel /></Boundary></aside></>}
      </div>
      <Palette />
      <SwitchDialog />
    </div>
  )
}

function Content() {
  const tab = useActiveTab()
  if (!tab) return null
  const view = (): ReactNode => {
    if (tab.type === 'chat') return <Chat key={tab.id} conversationId={tab.conversationId} />
    if (tab.type === 'file') return <Editor key={tab.id} path={tab.path} />
    if (tab.type === 'diff') return <Diff key={tab.id} tab={tab} />
    const Page = PAGES[tab.page]
    return <Page />
  }
  return <Boundary key={tab.id}><Suspense fallback={null}>{view()}</Suspense></Boundary>
}

function Tabs() {
  const { tabs, activeTab, conversations } = useApp()
  const docs = useDocs((s) => s.docs)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => { list.current?.querySelector('[aria-selected=true]')?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [activeTab])
  const icon = (t: Tab): ReactNode => {
    if (t.type === 'chat') return <AgentGlyph id={conversations.find((c) => c.id === t.conversationId)?.agentId ?? ''} size={15} />
    if (t.type === 'file' || t.type === 'diff') return <FileGlyph path={t.type === 'file' ? t.path : t.title} />
    return null
  }
  return (
    <div className="flex h-9 shrink-0 items-stretch border-b border-line">
      <div ref={list} role="tablist" aria-label="Open tabs" className="flex min-w-0 overflow-x-auto [scrollbar-width:none]" onKeyDown={(e) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
        if (!step) return
        const at = tabs.findIndex((t) => t.id === activeTab)
        useApp.setState({ activeTab: tabs[(at + step + tabs.length) % tabs.length]!.id })
        requestAnimationFrame(() => list.current?.querySelector<HTMLElement>('[aria-selected=true]')?.focus())
      }}>
        {tabs.map((t) => {
          const active = t.id === activeTab
          const dirty = t.type === 'file' && isDirty(docs[t.path])
          const title = tabTitle(t, conversations)
          return (
            <div key={t.id} className={cn('group relative flex max-w-52 shrink-0 items-center border-r border-line text-text-3', active ? 'bg-raised/70 text-text' : 'hover:text-text')} onAuxClick={(e) => { if (e.button === 1) closing.request(t.id) }}>
              <button type="button" role="tab" aria-selected={active} tabIndex={active ? 0 : -1} onClick={() => useApp.setState({ activeTab: t.id })} className="flex h-full min-w-0 items-center gap-1.5 pr-1 pl-3">{icon(t)}<span className={cn('truncate', t.type === 'diff' && 'italic')}>{title}</span></button>
              <button type="button" aria-label={`Close ${title}${dirty ? ', unsaved' : ''}`} onClick={() => closing.request(t.id)} className="mr-1 grid size-5 shrink-0 place-items-center rounded hover:bg-text/10">{dirty ? <><span className="size-2 rounded-full bg-accent group-hover:hidden" /><X size={12} className="hidden group-hover:block" /></> : <X size={12} className={active ? '' : 'opacity-0 group-hover:opacity-100'} />}</button>
              {active && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-primary" />}
            </div>
          )
        })}
      </div>
      <span className="grid place-items-center px-1"><IconButton label="New conversation" onClick={() => void useApp.getState().newConversation()}><Plus size={14} /></IconButton></span>
    </div>
  )
}
