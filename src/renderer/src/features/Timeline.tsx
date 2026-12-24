import { useEffect, useState } from 'react'
import type { ActivityEvent, ActivityKind, ActivityStatus } from '@shared/types'
import { api, errorText } from '@/lib/api'
import { useApp } from '@/state/app'
import { AgentGlyph } from '@/components/marks'
import { Step } from '@/components/Steps'
import { Button, Empty, Page, Select } from '@/components/ui'

const PAGE = 150
const KINDS: { value: ActivityKind | 'all'; label: string }[] = [
  { value: 'all', label: 'Everything' }, { value: 'prompt', label: 'Your messages' }, { value: 'edit', label: 'File changes' }, { value: 'command', label: 'Commands' }, { value: 'approval', label: 'Approvals' },
  { value: 'error', label: 'Errors' }, { value: 'memory', label: 'Memory' }, { value: 'switch', label: 'Agent switches' }, { value: 'git', label: 'Commits' }
]
const day = (t: number): string => new Date(t).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

export default function Timeline() {
  const project = useApp((s) => s.project)
  const agents = useApp((s) => s.agents)
  const conversations = useApp((s) => s.conversations)
  const [text, setText] = useState('')
  const [kind, setKind] = useState<ActivityKind | 'all'>('all')
  const [agentId, setAgentId] = useState('all')
  const [status, setStatus] = useState<ActivityStatus | 'all'>('all')
  const [days, setDays] = useState('all')
  const [events, setEvents] = useState<ActivityEvent[] | null>(null)
  const [more, setMore] = useState(false)
  const projectId = project?.id
  const fetchPage = async (before?: number): Promise<void> => {
    if (!projectId) return
    try {
      const page = await api('timeline:query', {
        projectId, limit: PAGE, ...(text.trim() ? { text: text.trim() } : {}), ...(kind !== 'all' ? { kind } : {}), ...(agentId !== 'all' ? { agentId } : {}), ...(status !== 'all' ? { status } : {}),
        ...(days !== 'all' ? { since: Date.now() - Number(days) * 86_400_000 } : {}), ...(before ? { before } : {})
      })
      setMore(page.length === PAGE)
      setEvents((old) => (before && old ? [...old, ...page] : page))
    } catch (e) {
      useApp.getState().notify('error', errorText(e))
    }
  }
  useEffect(() => {
    const timer = setTimeout(() => void fetchPage(), text ? 200 : 0)
    return () => clearTimeout(timer)
  }, [projectId, text, kind, agentId, status, days])
  if (!project) return <Empty icon={null} title="Open a project to see its history" />
  const title = (id: string | null): string => conversations.find((c) => c.id === id)?.title ?? 'Project'
  return (
    <Page title="History" description={`Everything agents have done in ${project.name}, as they reported it.`}>
      <div className="mb-5 flex flex-wrap gap-2">
        <input aria-label="Search history" className="field max-w-64" placeholder="Search history, files or commands" value={text} onChange={(e) => setText(e.target.value)} />
        <Select label="Type" className="min-w-32" value={kind} onChange={setKind} options={KINDS} />
        <Select label="Agent" className="min-w-32" value={agentId} onChange={setAgentId} options={[{ value: 'all', label: 'All agents' }, ...agents.map((a) => ({ value: a.id, label: a.name }))]} />
        <Select label="Status" className="min-w-32" value={status} onChange={setStatus} options={[{ value: 'all', label: 'Any status' }, { value: 'done', label: 'Completed' }, { value: 'failed', label: 'Failed' }, { value: 'cancelled', label: 'Stopped' }]} />
        <Select label="Date" className="min-w-32" value={days} onChange={setDays} options={[{ value: 'all', label: 'Any time' }, { value: '1', label: 'Last 24 hours' }, { value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }]} />
      </div>
      {events?.length === 0 && <Empty icon={null} title="Nothing here yet">{text || kind !== 'all' || agentId !== 'all' || status !== 'all' || days !== 'all' ? 'Try fewer filters.' : 'Activity appears once an agent starts working.'}</Empty>}
      {[...Map.groupBy(events ?? [], (e) => day(e.startedAt))].map(([d, list]) => (
        <section key={d} className="mb-6">
          <h2 className="mb-2 font-semibold">{d}</h2>
          {list.map((e, i) => {
            const starts = e.conversationId !== list[i - 1]?.conversationId
            return (
              <div key={e.id}>
                {starts && <button type="button" disabled={!e.conversationId} className="mt-3 mb-0.5 flex items-center gap-2 text-text-2 enabled:hover:text-text" onClick={() => useApp.getState().openChat(e.conversationId!)}>{e.agentId && <AgentGlyph id={e.agentId} size={16} />}<span className="truncate">{title(e.conversationId)}</span></button>}
                <div className="flex gap-3 [content-visibility:auto] [contain-intrinsic-size:auto_28px]"><time className="w-12 shrink-0 pt-1 text-xs text-text-3 tabular-nums">{new Date(e.startedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</time><div className="min-w-0 flex-1"><Step event={e} /></div></div>
              </div>
            )
          })}
        </section>
      ))}
      {more && <Button onClick={() => void fetchPage(events!.at(-1)!.startedAt)}>Show older activity</Button>}
    </Page>
  )
}
