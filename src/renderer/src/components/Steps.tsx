import { Bot, Brain, Check, ChevronRight, CircleAlert, Eye, FilePen, GitCommitHorizontal, Globe, Hand, MessageSquare, Minus, RefreshCcwDot, Search, SquareTerminal, Wrench } from 'lucide-react'
import { memo, useEffect, useState, type ReactNode } from 'react'
import type { ActivityEvent, ActivityKind } from '@shared/types'
import { cn, duration } from '@/lib/utils'
import { useApp } from '@/state/app'

const ICONS: Record<ActivityKind, ReactNode> = {
  prompt: <MessageSquare size={14} />, read: <Eye size={14} />, edit: <FilePen size={14} />, search: <Search size={14} />, command: <SquareTerminal size={14} />, web: <Globe size={14} />, tool: <Wrench size={14} />,
  approval: <Hand size={14} />, error: <CircleAlert size={14} />, switch: <RefreshCcwDot size={14} />, memory: <Brain size={14} />, checkpoint: <GitCommitHorizontal size={14} />, git: <GitCommitHorizontal size={14} />, turn: <Bot size={14} />
}
/** Recorded in one moment, so a duration would say nothing. */
const INSTANT: ActivityKind[] = ['prompt', 'memory', 'switch', 'checkpoint', 'error']
export const KindIcon = ({ kind }: { kind: ActivityKind }) => ICONS[kind]

/** Re-renders every second while something is running, for live durations. */
export function useClock(active: boolean): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active])
  return active ? Math.max(now, Date.now()) : now
}

export const Step = memo(function Step({ event: e }: { event: ActivityEvent }) {
  const [open, setOpen] = useState(false)
  const running = e.status === 'running' || e.status === 'waiting'
  const now = useClock(running)
  const body = [e.detail.command && e.detail.command !== e.title ? `$ ${e.detail.command}` : '', e.detail.output ?? '', !e.detail.output && !e.detail.command ? (e.detail.change?.text ?? e.detail.text ?? '') : ''].filter(Boolean).join('\n')
  const expandable = body.trim().length > 0
  const files = e.detail.files ?? []
  return (
    <div>
      <div className="flex min-h-7 items-center gap-2 text-text-2">
        <button type="button" disabled={!expandable} aria-expanded={expandable ? open : undefined} onClick={() => setOpen(!open)} className="flex min-w-0 flex-1 items-center gap-2 text-left enabled:hover:text-text">
          <span className={cn('text-text-3', running && 'animate-pulse text-accent-text', e.status === 'failed' && 'text-danger', e.status === 'waiting' && 'text-warn')}>{ICONS[e.kind]}</span>
          <span className={cn('truncate', e.kind === 'command' && e.title === e.detail.command && 'font-mono text-xs')}>{e.title}</span>
          {expandable && <ChevronRight size={12} className={cn('shrink-0 text-text-3 transition-transform', open && 'rotate-90')} />}
        </button>
        {files.slice(0, 2).map((f) => <button key={f} type="button" className="max-w-56 truncate font-mono text-xs text-accent-text hover:underline" onClick={() => useApp.getState().openFile(f)}>{f}</button>)}
        {files.length > 2 && <span className="text-xs text-text-3">+{files.length - 2}</span>}
        <span className="w-14 shrink-0 text-right text-xs text-text-3 tabular-nums">
          {e.status === 'waiting' ? 'waiting' : e.status === 'cancelled' ? 'stopped' : e.status === 'failed' && e.detail.exitCode ? `exit ${e.detail.exitCode}` : e.endedAt === e.startedAt || INSTANT.includes(e.kind) ? '' : duration((e.endedAt ?? now) - e.startedAt)}
        </span>
        <span role="img" className="w-3.5 shrink-0" aria-label={e.status}>{e.status === 'done' ? <Check size={13} className="text-ok" /> : e.status === 'failed' ? <CircleAlert size={13} className="text-danger" /> : e.status === 'cancelled' ? <Minus size={13} className="text-text-3" /> : null}</span>
      </div>
      {open && <pre className="selectable mt-1 mb-2 ml-[22px] max-h-72 overflow-auto rounded-md border border-line bg-bg/55 p-2.5 font-mono text-xs whitespace-pre-wrap text-text-2">{body}</pre>}
    </div>
  )
})

/** The agent's observable operations for one turn: open while it works, folded once it is done. */
export function Steps({ events, running }: { events: ActivityEvent[]; running: boolean }) {
  const [open, setOpen] = useState<boolean | null>(null)
  const shown = events.filter((e) => e.kind !== 'prompt' && e.kind !== 'error')
  if (shown.length === 0) return null
  const failed = shown.filter((e) => e.status === 'failed').length
  const expanded = open ?? running
  return (
    <div className="mb-3">
      <button type="button" aria-expanded={expanded} onClick={() => setOpen(!expanded)} className="flex h-7 items-center gap-1.5 text-text-3 hover:text-text">
        <ChevronRight size={13} className={cn('transition-transform', expanded && 'rotate-90')} />
        <span>{shown.length} {shown.length === 1 ? 'step' : 'steps'}{failed > 0 && <span className="text-danger">, {failed} failed</span>}</span>
      </button>
      {expanded && <div className="mt-0.5 border-l border-line pl-4">{shown.map((e) => <Step key={e.id} event={e} />)}</div>}
    </div>
  )
}
