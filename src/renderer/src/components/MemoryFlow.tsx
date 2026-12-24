import { ArrowRight, Brain } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { ActivityEvent } from '@shared/types'
import { api, on } from '@/lib/api'
import { ago, cn } from '@/lib/utils'
import { useApp } from '@/state/app'
import { AgentGlyph } from './marks'

type Note = NonNullable<ActivityEvent['detail']['notes']>[number]
interface Exchange { at: number; to: string; note: Note }
const isShared = (e: ActivityEvent): boolean => e.title.startsWith('Shared ')

/** What the memory did in this project, counted from recorded events. */
export function useMemoryFlow(projectId: string | undefined) {
  const [events, setEvents] = useState<ActivityEvent[]>([])
  /** Set for a moment when a note goes in or out. */
  const [pulse, setPulse] = useState<{ side: 'in' | 'out'; agentId: string | null } | null>(null)
  useEffect(() => {
    if (!projectId) return
    let timer: ReturnType<typeof setTimeout> | undefined
    void api('timeline:query', { projectId, kind: 'memory', limit: 500 }).then(setEvents).catch(() => {})
    const off = on('activity:upsert', (e) => {
      if (e.kind !== 'memory' || e.projectId !== projectId) return
      setEvents((all) => [e, ...all.filter((x) => x.id !== e.id)])
      setPulse({ side: isShared(e) ? 'out' : 'in', agentId: e.agentId })
      clearTimeout(timer)
      timer = setTimeout(() => setPulse(null), 2600)
    })
    return () => {
      off()
      clearTimeout(timer)
    }
  }, [projectId])
  return useMemo(() => {
    const learned = new Map<string, number>()
    const used = new Map<string, number>()
    const exchanges: Exchange[] = []
    for (const e of events) {
      if (!e.agentId || !e.detail.notes) continue
      const side = isShared(e) ? used : learned
      side.set(e.agentId, (side.get(e.agentId) ?? 0) + e.detail.notes.length)
      if (isShared(e)) for (const note of e.detail.notes) if (note.from !== e.agentId) exchanges.push({ at: e.startedAt, to: e.agentId, note })
    }
    return { learned, used, exchanges, pulse }
  }, [events, pulse])
}

/** Agents that learned something on the left, the memory in the middle, and agents that used it on the right. */
export function MemoryFlow({ projectId, count }: { projectId: string; count: number }) {
  const { learned, used, exchanges, pulse } = useMemoryFlow(projectId)
  const agents = useApp((s) => s.agents)
  const name = (id: string): string => agents.find((a) => a.id === id)?.name ?? id
  const side = (title: string, all: Map<string, number>, empty: string, which: 'in' | 'out') => (
    <div className="min-w-0 flex-1">
      <h2 className="mb-2 text-xs text-text-3">{title}</h2>
      {all.size === 0 ? <p className="text-text-3">{empty}</p> : <ul className="space-y-1.5">{[...all].slice(0, 5).map(([id, n]) => <li key={id} className={cn('flex h-9 items-center gap-2.5 rounded-lg border border-line bg-raised/60 px-2.5 transition-colors duration-500', pulse?.side === which && pulse.agentId === id && 'border-accent bg-primary/16')}><AgentGlyph id={id} size={20} /><span className="min-w-0 flex-1 truncate">{name(id)}</span><span className="font-semibold tabular-nums">{n}</span></li>)}</ul>}
    </div>
  )
  const line = (which: 'in' | 'out') => <svg aria-hidden className="h-6 w-10 shrink-0 self-center sm:w-16" viewBox="0 0 64 24" preserveAspectRatio="none"><path d="M0 12H64" className={cn('fill-none stroke-line', pulse?.side === which && 'animate-flow stroke-accent')} strokeWidth="2" strokeDasharray="6 6" /></svg>
  return (
    <section aria-label="How agents share what they learn" className="mb-6 rounded-2xl border border-line bg-bg/40 p-5">
      <div className="flex items-stretch">
        {side('Learned by', learned, 'Nothing yet. Finished work is noted by itself.', 'in')}{line('in')}
        <div className="flex shrink-0 flex-col items-center justify-center"><span className={cn('grid size-20 place-items-center rounded-full border-2 border-primary bg-primary/14 transition-shadow duration-500', pulse && 'shadow-[0_0_40px_-4px_var(--accent)]')}><Brain size={34} className={cn('text-accent-text', pulse && 'animate-breathe')} /></span><p className="mt-2 font-semibold"><span className="tabular-nums">{count}</span> {count === 1 ? 'note' : 'notes'}</p></div>
        {line('out')}{side('Used by', used, 'Nobody has needed them yet.', 'out')}
      </div>
      {exchanges.length > 0 && (
        <ul aria-label="Passed on lately" className="mt-5 space-y-1.5 border-t border-line pt-3.5">
          {exchanges.slice(0, 4).map((x, i) => (
            <li key={`${x.at}${i}`} className="flex items-center gap-2 text-text-2">{x.note.from ? <AgentGlyph id={x.note.from} size={17} /> : <span className="text-xs text-text-3">You</span>}<ArrowRight size={12} className="shrink-0 text-text-3" /><AgentGlyph id={x.to} size={17} /><span className="min-w-0 flex-1 truncate">{name(x.to)} used “{x.note.title}”{x.note.from ? `, learned by ${name(x.note.from)}` : ', written by you'}</span><span className="shrink-0 text-xs text-text-3">{ago(x.at)}</span></li>
          ))}
        </ul>
      )}
    </section>
  )
}
