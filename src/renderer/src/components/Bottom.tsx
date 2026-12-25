import { FitAddon } from '@xterm/addon-fit'
import { SearchAddon } from '@xterm/addon-search'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { CircleAlert, Columns2, Eraser, Plus, Search, Sparkles, SquareTerminal, TriangleAlert, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { api, errorText, on } from '@/lib/api'
import { useTokens } from '@/lib/theme'
import type { RunningProcess } from '@shared/types'
import { localUrl } from '@shared/preview'
import { cn, duration } from '@/lib/utils'
import { useApp, type BottomView } from '@/state/app'
import { openPreview } from '@/state/preview'
import { AgentGlyph } from './marks'
import { useClock } from './Steps'
import { Button, IconButton } from './ui'

interface Term { id: string; title: string; xterm: Terminal; fit: FitAddon; search: SearchAddon; element: HTMLDivElement; exited: boolean; url?: string }
interface Terms {
  list: Term[]
  active: string | null
  /** Shown to the right of the active terminal. */
  side: string | null
}
export const useTerms = create<Terms>()(() => ({ list: [], active: null, side: null }))
const find = (id: string): Term | undefined => useTerms.getState().list.find((t) => t.id === id)

on('terminal:data', ({ id, data }) => {
  const term = find(id)
  term?.xterm.write(data)
  const url = localUrl(data)
  if (term && url && url !== term.url) useTerms.setState((s) => ({ list: s.list.map((t) => (t.id === id ? { ...t, url } : t)) }))
})
on('terminal:exit', ({ id, exitCode }) => {
  find(id)?.xterm.write(`\r\n\x1b[2mProcess ended with code ${exitCode}\x1b[0m\r\n`)
  useTerms.setState((s) => ({ list: s.list.map((t) => (t.id === id ? { ...t, exited: true } : t)) }))
})

/** Opens an address printed in a terminal: in the browser, or in the preview when it is a server on this computer. */
function openLink(xterm: Terminal, address: string): void {
  // Dragging over an address selects it.
  if (xterm.hasSelection()) return
  const local = localUrl(`${address} `)
  if (local) openPreview(local)
  else if (address.startsWith('https://')) void api('app:openExternal', address).catch((e: unknown) => useApp.getState().notify('error', errorText(e)))
  else useApp.getState().notify('info', 'Only https addresses are opened. Select it and copy it to open it yourself.')
}
function copySelection(xterm: Terminal): void {
  navigator.clipboard.writeText(xterm.getSelection()).catch((e: unknown) => useApp.getState().notify('error', `That could not be copied: ${errorText(e)}`))
}
const isMac = navigator.userAgent.includes('Mac')
/** Copy and paste with the keys people know. Control and C still stops a program when nothing is selected. */
function clipboardKeys(xterm: Terminal, e: KeyboardEvent): boolean {
  if (e.type !== 'keydown' || e.altKey || (isMac ? !e.metaKey || e.ctrlKey : !e.ctrlKey || e.metaKey)) return true
  const key = e.key.toLowerCase()
  if (key === 'c' && xterm.hasSelection()) {
    e.preventDefault()
    copySelection(xterm)
    if (!isMac) xterm.clearSelection()
    return false
  }
  if (key === 'c' && e.shiftKey) {
    e.preventDefault()
    return false
  }
  // Left to the window, which pastes into the terminal.
  return key !== 'v'
}

export async function openTerminal(command?: string, run = false): Promise<void> {
  const { project, settings, notify, setLayout } = useApp.getState()
  useApp.setState({ bottomView: 'terminal', focusMode: false })
  setLayout({ bottom: true })
  const xterm = new Terminal({ fontFamily: "'JetBrains Mono Variable', monospace", fontSize: settings.terminalFontSize, lineHeight: 1.25, cursorBlink: true, allowTransparency: true, scrollback: 10_000, macOptionIsMeta: true, macOptionClickForcesSelection: true })
  const fit = new FitAddon()
  const search = new SearchAddon()
  xterm.loadAddon(fit)
  xterm.loadAddon(search)
  // The address is shown while pointing at it, because the text of a link can name another one.
  const hover = { hover: (_: MouseEvent, address: string) => { if (xterm.element) xterm.element.title = address }, leave: () => { if (xterm.element) xterm.element.title = '' } }
  xterm.loadAddon(new WebLinksAddon((_, address) => openLink(xterm, address), hover))
  xterm.options.linkHandler = { activate: (_, address) => openLink(xterm, address), ...hover }
  xterm.attachCustomKeyEventHandler((e) => clipboardKeys(xterm, e))
  try {
    const info = await api('terminal:create', project?.id ?? null, 100, 24)
    const element = document.createElement('div')
    element.className = 'size-full'
    xterm.onData((data) => void api('terminal:write', info.id, data))
    xterm.onResize(({ cols, rows }) => void api('terminal:resize', info.id, cols, rows))
    useTerms.setState((s) => ({ list: [...s.list, { id: info.id, title: info.title, xterm, fit, search, element, exited: false }], active: info.id }))
    // Unless the person has just pressed a button for this very command, it is typed but not run, so they see it first and press Enter.
    if (command) setTimeout(() => void api('terminal:write', info.id, run ? `${command}\r` : command), 600)
  } catch (error) {
    xterm.dispose()
    notify('error', `The terminal could not start: ${errorText(error)}`)
  }
}
function closeTerminal(id: string): void {
  const t = find(id)
  void api('terminal:kill', id)
  t?.xterm.dispose()
  useTerms.setState((s) => {
    const list = s.list.filter((x) => x.id !== id)
    const side = s.side === id ? null : s.side
    const active = s.active === id ? (side ?? list.at(-1)?.id ?? null) : s.active
    return { list, active, side: side === active ? null : side }
  })
}
/** Choosing the terminal on the right swaps the two, so both stay in view. */
const choose = (id: string): void => useTerms.setState((s) => ({ active: id, side: s.side === id ? s.active : s.side }))
async function splitTerminal(): Promise<void> {
  const { side, active } = useTerms.getState()
  if (side) useTerms.setState({ side: null })
  else {
    await openTerminal()
    if (active && useTerms.getState().active !== active) useTerms.setState({ side: active })
  }
}

const VIEWS: [BottomView, string][] = [['terminal', 'Terminal'], ['problems', 'Problems'], ['processes', 'Running'], ['logs', 'Logs']]

export function Bottom() {
  const view = useApp((s) => s.bottomView)
  const problems = useApp((s) => s.problems)
  const { list, active, side } = useTerms()
  const [searching, setSearching] = useState(false)
  const current = list.find((t) => t.id === active)
  const beside = list.find((t) => t.id === side)
  useEffect(() => { if (view === 'terminal' && useTerms.getState().list.length === 0) void openTerminal() }, [view])
  const ask = (): void => {
    const text = current?.xterm.getSelection().trim()
    if (!text) useApp.getState().notify('info', 'Select some terminal output first.')
    else void useApp.getState().continueChat({ text: `Explain this terminal output and suggest a fix if something failed.\n\n\`\`\`\n${text}\n\`\`\`` })
  }
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-line px-1.5">
        {VIEWS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={view === id} onClick={() => useApp.setState({ bottomView: id })} className={cn('h-6 rounded-md px-2 text-xs text-text-3 hover:text-text', view === id && 'bg-text/8 text-text')}>
            {label}{id === 'problems' && problems.length > 0 && <span className="ml-1.5 tabular-nums">{problems.length}</span>}
          </button>
        ))}
        {view === 'terminal' && (
          <>
            <span className="mx-1 h-4 w-px bg-line" />
            <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
              {list.map((t, i) => (
                <span key={t.id} className={cn('flex h-6 shrink-0 items-center rounded-md text-xs text-text-3', (t.id === active || t.id === side) && 'bg-primary/16 text-text')}>
                  <button type="button" className="h-full pl-2" onClick={() => choose(t.id)}>{t.title} {i + 1}{t.exited && ' (ended)'}</button>
                  <button type="button" aria-label={`Close ${t.title} ${i + 1}`} className="grid size-6 place-items-center hover:text-text" onClick={() => closeTerminal(t.id)}><X size={11} /></button>
                </span>
              ))}
            </div>
            {current?.url && !current.exited && <Button size="sm" variant="ghost" onClick={() => openPreview(current.url!)}>Preview {current.url.replace('http://', '')}</Button>}
            <IconButton label="New terminal" onClick={() => void openTerminal()}><Plus size={14} /></IconButton>
            <IconButton label={side ? 'Show one terminal' : 'Split terminal'} active={side !== null} onClick={() => void splitTerminal()}><Columns2 size={13} /></IconButton>
            <IconButton label="Search output" active={searching} onClick={() => setSearching(!searching)}><Search size={13} /></IconButton>
            <IconButton label="Ask an agent about the selection" onClick={ask}><Sparkles size={13} /></IconButton>
            <IconButton label="Clear" onClick={() => current?.xterm.clear()}><Eraser size={13} /></IconButton>
          </>
        )}
        {view !== 'terminal' && <span className="flex-1" />}
        <IconButton label="Close panel" onClick={() => useApp.getState().setLayout({ bottom: false })}><X size={14} /></IconButton>
      </div>
      {searching && view === 'terminal' && (
        <input autoFocus aria-label="Search terminal output" placeholder="Search output, Enter for next" className="bare h-8 border-b border-line bg-transparent px-3 text-xs" onChange={(e) => current?.search.findNext(e.target.value, { incremental: true })}
          onKeyDown={(e) => { if (e.key === 'Enter') current?.search[e.shiftKey ? 'findPrevious' : 'findNext'](e.currentTarget.value); if (e.key === 'Escape') setSearching(false) }} />
      )}
      <div className="min-h-0 flex-1">{view === 'terminal' ? <div className="flex h-full divide-x divide-line">{beside && <div className="min-w-0 flex-1"><TerminalPane key={beside.id} term={beside} /></div>}{current && <div className="min-w-0 flex-1"><TerminalPane key={current.id} term={current} focus /></div>}</div> : view === 'problems' ? <Problems /> : view === 'processes' ? <Processes /> : <Logs />}</div>
    </div>
  )
}

function TerminalPane({ term, focus = false }: { term: Term; focus?: boolean }) {
  const host = useRef<HTMLDivElement>(null)
  const tokens = useTokens()
  const mode = useApp((s) => s.settings.colorMode)
  const fontSize = useApp((s) => s.settings.terminalFontSize)
  useEffect(() => {
    const el = host.current!
    el.appendChild(term.element)
    if (!term.xterm.element) term.xterm.open(term.element)
    const observer = new ResizeObserver(() => { if (el.clientHeight > 20) term.fit.fit() })
    observer.observe(el)
    if (focus) term.xterm.focus()
    return () => {
      observer.disconnect()
      term.element.remove()
    }
  }, [term])
  useEffect(() => {
    term.xterm.options.fontSize = fontSize
    term.xterm.options.theme = {
      background: '#00000000', foreground: tokens.text!, cursor: tokens.accent!, selectionBackground: `${tokens.primary}66`, brightBlack: tokens['text-3']!, red: tokens.danger!, green: tokens.ok!, yellow: tokens.warn!, blue: tokens['accent-text']!,
      ...(mode === 'light' ? { white: '#3f3f46', brightWhite: '#18181b', cyan: '#0e7490', magenta: '#9d3fae' } : {})
    }
    if (host.current && host.current.clientHeight > 20) term.fit.fit()
  }, [term, tokens, mode, fontSize])
  return <div ref={host} className="size-full" />
}

/** Everything Linkit has started and not yet ended. */
function Processes() {
  const [list, setList] = useState<RunningProcess[] | null>(null)
  const agents = useApp((s) => s.agents)
  const now = useClock(true)
  const load = (): void => void api('processes:list').then(setList).catch(() => {})
  useEffect(() => {
    load()
    const timer = setInterval(load, 2000)
    return () => clearInterval(timer)
  }, [])
  const stop = async (p: RunningProcess): Promise<void> => {
    if (p.kind === 'terminal') closeTerminal(p.id)
    else await api('processes:stop', p.kind, p.id).catch((e: unknown) => useApp.getState().notify('error', errorText(e)))
    load()
  }
  if (!list) return null
  if (list.length === 0) return <p className="px-4 py-3 text-text-3">Nothing is running. Agents and terminals appear here while they are open.</p>
  return (
    <ul className="h-full overflow-y-auto p-1.5">
      {list.map((p) => (
        <li key={p.id} className="flex h-9 items-center gap-2.5 rounded-md px-2 hover:bg-text/5">
          {p.agentId ? <AgentGlyph id={p.agentId} size={17} /> : <SquareTerminal size={15} className="w-[17px] text-text-3" />}
          <span className="min-w-0 truncate">{p.title}</span>
          <span className="shrink-0 text-xs text-text-3">{p.agentId ? `${agents.find((a) => a.id === p.agentId)?.name ?? p.agentId}, ${p.busy ? 'working' : 'waiting for your next message'}` : p.kind === 'server' ? 'Left running by an agent' : 'Terminal'}, {duration(now - p.startedAt)}</span>
          <span className="flex-1" />
          {p.url && <Button size="sm" variant="ghost" onClick={() => openPreview(p.url!)}>Preview</Button>}
          <Button size="sm" variant="ghost" onClick={() => void stop(p)}>End</Button>
        </li>
      ))}
    </ul>
  )
}

function Problems() {
  const problems = useApp((s) => s.problems)
  if (problems.length === 0) return <p className="px-4 py-3 text-text-3">No syntax problems in the files you have open.</p>
  return (
    <div className="h-full overflow-y-auto p-1.5">
      {problems.map((p, i) => (
        <button key={i} type="button" className="row" onClick={() => useApp.getState().openFile(p.path, p.line)}>
          {p.severity === 'error' ? <CircleAlert size={14} className="shrink-0 text-danger" /> : <TriangleAlert size={14} className="shrink-0 text-warn" />}
          <span className="min-w-0 truncate">{p.message}</span><span className="ml-auto shrink-0 text-xs text-text-3">{p.path}:{p.line}</span>
        </button>
      ))}
    </div>
  )
}
function Logs() {
  const logs = useApp((s) => s.logs)
  const [scope, setScope] = useState('')
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [logs.length])
  const shown = logs.filter((l) => !scope || l.scope === scope).slice(-400)
  return (
    <div className="flex h-full flex-col">
      <div className="flex gap-1 px-2 pt-1.5">{['', ...new Set(logs.map((l) => l.scope))].map((s) => <button key={s} type="button" aria-pressed={s === scope} onClick={() => setScope(s)} className={cn('rounded px-1.5 text-xs text-text-3 hover:text-text', s === scope && 'bg-text/8 text-text')}>{s || 'All'}</button>)}</div>
      <div className="selectable min-h-0 flex-1 overflow-y-auto px-3 py-2 font-mono text-xs">
        {shown.length === 0 && <p className="font-sans text-sm text-text-3">Nothing has been logged yet.</p>}
        {shown.map((l, i) => <p key={i} className="[overflow-wrap:anywhere] whitespace-pre-wrap"><span className="text-text-3">{new Date(l.time).toLocaleTimeString()} {l.scope}</span> <span className={l.level === 'error' ? 'text-danger' : l.level === 'warn' ? 'text-warn' : 'text-text-2'}>{l.message}</span></p>)}
        <div ref={end} />
      </div>
    </div>
  )
}
