import { Brain, ChevronRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { ActivityEvent } from '@shared/types'
import { cn } from '@/lib/utils'
import { useApp } from '@/state/app'
import { AgentGlyph } from './marks'

/** What shared memory did for one answer: the notes the agent was given, who had learned them, and what was noted down after. */
export function Notes({ events, agentId }: { events: ActivityEvent[]; agentId: string }) {
  const [open, setOpen] = useState(false)
  const agents = useApp((s) => s.agents)
  const { given, learned } = useMemo(() => {
    const notes = events.filter((e) => e.kind === 'memory' && e.detail.notes)
    const shared = (e: ActivityEvent): boolean => e.title.startsWith('Shared ')
    return { given: notes.filter(shared).flatMap((e) => e.detail.notes!), learned: notes.filter((e) => !shared(e)).flatMap((e) => e.detail.notes!) }
  }, [events])
  if (given.length + learned.length === 0) return null
  const name = (id: string): string => agents.find((a) => a.id === id)?.name ?? id
  const others = [...new Set(given.map((n) => n.from).filter((id): id is string => id !== null && id !== agentId))]
  const parts = [given.length > 0 && `Used ${given.length} shared ${given.length === 1 ? 'note' : 'notes'}${others.length ? `, learned from ${others.map(name).join(' and ')}` : ''}`, learned.length > 0 && `${given.length ? 'n' : 'N'}oted ${learned.length === 1 ? 'one new thing' : `${learned.length} new things`} for every agent`].filter(Boolean)
  return (
    <div className="mt-3">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="inline-flex min-h-7 items-center gap-2 rounded-full border border-primary/35 bg-primary/10 px-3 py-1 text-left text-xs text-text-2 hover:text-text">
        <Brain size={13} className="shrink-0 text-accent-text" />{others.map((id) => <AgentGlyph key={id} id={id} size={15} />)}<span>{parts.join('; ')}</span><ChevronRight size={12} className={cn('shrink-0 transition-transform', open && 'rotate-90')} />
      </button>
      {open && (
        <ul className="mt-2 space-y-1 border-l border-primary/35 pl-4 text-text-2">
          {given.map((n, i) => <li key={`g${i}`} className="selectable">{n.title}<span className="text-xs text-text-3">, {n.from ? `learned by ${name(n.from)}` : 'from you'}</span></li>)}
          {learned.map((n, i) => <li key={`l${i}`} className="selectable">{n.title}<span className="text-xs text-text-3">, new</span></li>)}
          <li><button type="button" className="text-xs text-accent-text hover:underline" onClick={() => useApp.getState().openPage('memory')}>Open shared memory</button></li>
        </ul>
      )}
    </div>
  )
}
