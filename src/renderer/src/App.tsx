import { Columns2, FilePen, Globe, Plus, X } from 'lucide-react'
import { MotionConfig } from 'motion/react'
import { Component, lazy, Suspense, useEffect, useRef, useState, type ErrorInfo, type ReactNode } from 'react'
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
import { api, on } from '@/lib/api'
import { closing, runCommand } from '@/lib/commands'
import { useApplyTheme, useReducedMotion } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { inRow, tabTitle, useActiveTab, useApp, type Tab } from '@/state/app'
import { isDirty, useDocs } from '@/state/docs'
import Chat from '@/features/Chat'
import Home from '@/features/Home'

const Editor = lazy(() => import('@/features/Editor'))
const Preview = lazy(() => import('@/features/Preview'))
const Live = lazy(() => import('@/features/Live'))
const Diff = lazy(() => import('@/features/Diff'))
const Comparison = lazy(() => import('@/features/Compare').then((m) => ({ default: m.Comparison })))
const Onboarding = lazy(() => import('@/features/Onboarding'))
const PAGES = { home: Home, agents: lazy(() => import('@/features/Agents')), orchestra: lazy(() => import('@/features/Orchestra')), memory: lazy(() => import('@/features/Memory')), tasks: lazy(() => import('@/features/Tasks')), timeline: lazy(() => import('@/features/Timeline')), compare: lazy(() => import('@/features/Compare')), extensions: lazy(() => import('@/features/Extensions')), settings: lazy(() => import('@/features/Settings')) }

class Boundary extends Component<{ children: ReactNode }, { error: Error | null; shown: boolean }> {
  override state = { error: null as Error | null, shown: false }
  private retried = false
  static getDerivedStateFromError = (error: Error) => ({ error })
  /** A fault often passes, so the view is drawn once more before anyone is bothered with it. */
  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(error, info.componentStack)
    if (this.retried) this.setState({ shown: true })
    else setTimeout(() => this.setState({ error: null }), 200)
    this.retried = true
  }
  override render(): ReactNode {
    if (!this.state.error) return this.props.children
    if (!this.state.shown) return null
    return (
      <div role="alert" className="grid h-full place-items-center p-8 text-center"><div><p className="font-semibold">This view could not be shown</p><p className="mt-1 max-w-md text-text-2">The rest of the app still works, and your conversations and files are not affected.</p><Button className="mt-4" onClick={() => this.setState({ error: null, shown: false })}>Try again</Button></div></div>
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
  useEffect(() => on('files:show', ({ path }) => useApp.getState().openFile(path)), [])
  // The separate window follows the folder's chat.
  useEffect(() => useApp.subscribe((s, prev) => { if (s.chatId && s.chatId !== prev.chatId) void api('activity:follow', s.chatId) }), [])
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
          <main className="pane flex min-h-0 flex-1 flex-col"><Tabs /><Panes /></main>
          {!focus && layout.bottom && <><Splitter target="bottomHeight" label="Resize bottom panel" /><section aria-label="Bottom panel" className="pane shrink-0" style={{ height: layout.bottomHeight }}><Boundary><Bottom /></Boundary></section></>}
        </div>
        {!focus && layout.intel && <><Splitter target="intelWidth" label="Resize agent panel" /><aside aria-label="Agent panel" className="pane shrink-0" style={{ width: layout.intelWidth }}><Boundary><Intel /></Boundary></aside></>}
      </div>
      <Palette />
      <SwitchDialog />
    </div>
  )
}

/** The active tab, and beside it the one the person moved to the right. */
function Panes() {
  const tab = useActiveTab()
  const beside = useApp((s) => s.tabs.find((t) => t.id === s.splitTab))
  const conversations = useApp((s) => s.conversations)
  const [share, setShare] = useState(0.5)
  const box = useRef<HTMLDivElement>(null)
  const resize = (next: number): void => setShare(Math.min(0.8, Math.max(0.2, next)))
  return (
    <div ref={box} className="flex min-h-0 flex-1">
      <div data-tab={tab?.id} className="min-w-0" style={{ flex: beside ? `${share} 1 0` : '1' }}>{tab && <Content key={tab.id} tab={tab} />}</div>
      {beside && (
        <>
          <div role="separator" tabIndex={0} aria-label="Resize the two sides" aria-orientation="vertical" aria-valuenow={Math.round(share * 100)} aria-valuemin={20} aria-valuemax={80} className="w-1 shrink-0 cursor-col-resize touch-none border-l border-line hover:bg-accent/60"
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={(e) => { if (!e.currentTarget.hasPointerCapture(e.pointerId)) return; const r = box.current!.getBoundingClientRect(); resize((e.clientX - r.left) / r.width) }}
            onKeyDown={(e) => { const step = { ArrowLeft: -0.05, ArrowRight: 0.05 }[e.key]; if (step) resize(share + step) }} />
          <section aria-label="Right side" data-tab={beside.id} className="flex min-w-0 flex-col" style={{ flex: `${1 - share} 1 0` }}>
            <div className="flex h-8 shrink-0 items-center gap-2 border-b border-line pr-1 pl-3 text-xs text-text-2"><span className="min-w-0 flex-1 truncate">{tabTitle(beside, conversations)}</span><IconButton label="Close the right side" className="size-6" onClick={() => useApp.setState({ splitTab: null })}><X size={12} /></IconButton></div>
            <div className="min-h-0 flex-1"><Content key={beside.id} tab={beside} /></div>
          </section>
        </>
      )}
    </div>
  )
}

function Content({ tab }: { tab: Tab }) {
  const view = (): ReactNode => {
    if (tab.type === 'chat') return <Chat key={tab.id} conversationId={tab.conversationId} />
    if (tab.type === 'file') return <Editor key={tab.id} path={tab.path} />
    if (tab.type === 'diff') return <Diff key={tab.id} tab={tab} />
    if (tab.type === 'preview') return <Preview url={tab.url} />
    if (tab.type === 'live') return <Live key={tab.id} conversationId={tab.conversationId} />
    if (tab.type === 'compare') return <Comparison key={tab.id} groupId={tab.groupId} />
    const Page = PAGES[tab.page]
    return <Page />
  }
  return <Boundary key={tab.id}><Suspense fallback={null}>{view()}</Suspense></Boundary>
}

function Tabs() {
  const { tabs: all, activeTab, splitTab, conversations } = useApp()
  const tabs = inRow(all)
  const docs = useDocs((s) => s.docs)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => { list.current?.querySelector('[aria-selected=true]')?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [activeTab])
  const icon = (t: Tab): ReactNode => {
    if (t.type === 'chat') return <AgentGlyph id={conversations.find((c) => c.id === t.conversationId)?.agentId ?? ''} size={15} />
    if (t.type === 'file' || t.type === 'diff') return <FileGlyph path={t.type === 'file' ? t.path : t.title} />
    if (t.type === 'preview') return <Globe size={14} className="shrink-0" />
    if (t.type === 'live') return <FilePen size={14} className="shrink-0" />
    return null
  }
  return (
    <div className="flex h-9 shrink-0 items-stretch border-b border-line">
      <div ref={list} role="tablist" aria-label="Open tabs" className="flex min-w-0 overflow-x-auto [scrollbar-width:none]" onKeyDown={(e) => {
        if (e.key === 'Delete' || e.key === 'Backspace') closing.request(activeTab)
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
              <button type="button" role="tab" aria-selected={active} tabIndex={active ? 0 : -1} onClick={() => useApp.setState({ activeTab: t.id })} className="flex h-full min-w-0 items-center gap-1.5 pr-1 pl-3">{icon(t)}<span className={cn('truncate', t.type === 'diff' && 'italic')}>{title}</span>{dirty && <span className="sr-only">, unsaved</span>}</button>
              {/* For the mouse. From the keyboard, the Delete key closes a tab, because a tab list may only hold tabs. */}
              <button type="button" aria-hidden tabIndex={-1} title={`Close ${title}`} onClick={() => closing.request(t.id)} className="mr-1 grid size-5 shrink-0 place-items-center rounded hover:bg-text/10">{dirty ? <><span className="size-2 rounded-full bg-accent group-hover:hidden" /><X size={12} className="hidden group-hover:block" /></> : <X size={12} className={active ? '' : 'opacity-0 group-hover:opacity-100'} />}</button>
              {active && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-primary" />}
            </div>
          )
        })}
      </div>
      <span className="grid place-items-center px-1"><IconButton label="New conversation" onClick={() => void useApp.getState().newConversation()}><Plus size={14} /></IconButton></span>
      <span className="flex-1" /><span className="grid place-items-center px-1"><IconButton label={splitTab ? 'Join the two sides' : 'Move this tab to the right side'} active={splitTab !== null} onClick={() => useApp.getState().toggleSplit()}><Columns2 size={14} /></IconButton></span>
    </div>
  )
}
