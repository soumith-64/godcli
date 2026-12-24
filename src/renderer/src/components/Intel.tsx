import { Check, Circle, LoaderCircle, RefreshCcwDot } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn, compact, duration } from '@/lib/utils'
import { selectActiveAgent, useActiveConversation, useApp } from '@/state/app'
import { useChat } from '@/state/chat'
import { AgentGlyph, FileGlyph, StateDot, type AgentState, missingText } from './marks'
import { KindIcon, useClock } from './Steps'
import { Button, Menu } from './ui'

const Section = ({ title, children }: { title: string; children: ReactNode }) => <section className="border-t border-line px-3.5 py-3"><h3 className="mb-1.5 text-xs font-semibold text-text-3">{title}</h3>{children}</section>

/** What the active agent is doing, built only from events it has reported. */
export function Intel() {
  const agentId = useApp(selectActiveAgent)
  const agents = useApp((s) => s.agents)
  const agent = agents.find((a) => a.id === agentId)
  const conversation = useActiveConversation()
  const chat = useChat(conversation?.id ?? null)
  const allApprovals = useApp((s) => s.approvals)
  const approvals = allApprovals.filter((a) => a.conversationId === conversation?.id)
  const running = chat.runningSince !== null
  const now = useClock(running)

  const lastTurn = chat.messages.findLast((m) => m.role === 'assistant')
  const turn = chat.events.filter((e) => e.turnId === lastTurn?.turnId)
  const current = turn.findLast((e) => e.status === 'running')
  const done = turn.filter((e) => e.status === 'done' && !['prompt', 'memory', 'approval'].includes(e.kind))
  const errors = turn.filter((e) => e.status === 'failed')
  const memories = turn.filter((e) => e.kind === 'memory' && e.title.startsWith('Shared')).flatMap((e) => (e.detail.text ?? '').split('\n'))
  const touched = [...new Set(turn.filter((e) => e.kind === 'edit').flatMap((e) => e.detail.files ?? []))]
  const objective = chat.messages.find((m) => m.role === 'user')?.content
  const state: AgentState = !agent?.installed ? 'offline' : approvals.length ? 'waiting' : running ? 'working' : lastTurn?.status === 'error' ? 'error' : lastTurn?.status === 'complete' ? 'done' : 'idle'
  const label = { offline: agent ? missingText(agent) : 'Not set up', waiting: 'Waiting for you', working: `Working, ${duration(now - (chat.runningSince ?? now))}`, error: 'Stopped with an error', done: 'Finished', idle: agent?.auth === 'signed-out' ? 'Signed out' : 'Ready' }[state]
  const u = chat.usage

  return (
    <div className="h-full overflow-y-auto">
      <div className="flex items-center gap-3 px-3.5 py-3.5">
        <AgentGlyph id={agentId} size={34} />
        <div className="min-w-0 flex-1"><p className="truncate font-semibold">{agent?.name ?? 'No agent'}</p><p className="flex items-center gap-1.5 text-xs text-text-2"><StateDot state={state} />{label}</p></div>
      </div>
      {conversation && chat.messages.length > 0 && (
        <div className="px-3.5 pb-3.5">
          <Menu header="Hand this conversation to" trigger={<Button className="w-full" disabled={running}><RefreshCcwDot size={14} />Switch agent</Button>} items={agents.filter((a) => a.id !== agentId).map((a) => ({ label: a.name, icon: <AgentGlyph id={a.id} size={18} />, disabled: !a.installed, ...(a.installed ? {} : { hint: missingText(a) }), onSelect: () => useApp.setState({ switching: { conversationId: conversation.id, agentId: a.id } }) }))} />
        </div>
      )}
      {!conversation && <p className="border-t border-line px-3.5 py-3 text-text-3">Open a conversation to follow what its agent is doing.</p>}
      {objective && <Section title="Objective"><p className="selectable line-clamp-4 [overflow-wrap:anywhere]">{objective}</p></Section>}
      {running && <Section title="Now"><p className="flex items-center gap-2"><span className="text-accent-text">{current ? <KindIcon kind={current.kind} /> : <LoaderCircle size={14} className="animate-spin" />}</span><span className="truncate">{current?.title ?? chat.waiting ?? (lastTurn?.content ? 'Writing' : 'Waiting for the model')}</span></p></Section>}
      {chat.plan.length > 0 && (
        <Section title={`Plan, ${chat.plan.filter((p) => p.status === 'done').length} of ${chat.plan.length} done`}>
          <ol className="space-y-1.5">{chat.plan.map((p, i) => <li key={i} className={cn('flex gap-2', p.status === 'done' && 'text-text-3')}><span className="mt-[3px] shrink-0">{p.status === 'done' ? <Check size={13} className="text-ok" /> : p.status === 'running' && running ? <LoaderCircle size={13} className="animate-spin text-accent-text" /> : <Circle size={13} className="text-text-3" />}</span>{p.text}</li>)}</ol>
        </Section>
      )}
      {touched.length > 0 && <Section title={running ? 'Files being changed' : 'Files changed'}>{touched.slice(0, 12).map((f) => <button key={f} type="button" className="row min-h-6 px-1 text-xs" onClick={() => useApp.getState().openFile(f)}><FileGlyph path={f} /><span className="truncate" title={f}>{f}</span></button>)}</Section>}
      {errors.length > 0 && <Section title="Problems">{errors.slice(-5).map((e) => <p key={e.id} className="truncate text-danger" title={e.detail.output}>{e.title}{e.detail.output && <span className="block truncate text-xs text-text-3">{e.detail.output.split('\n')[0]}</span>}</p>)}</Section>}
      {done.length > 0 && <Section title={`Completed, ${done.length}`}>{done.slice(-6).map((e) => <p key={e.id} className="flex items-center gap-2 py-0.5 text-text-2"><span className="text-text-3"><KindIcon kind={e.kind} /></span><span className="truncate">{e.title}</span></p>)}</Section>}
      {memories.length > 0 && <Section title="Memories shared this turn">{memories.map((m, i) => <p key={i} className="truncate text-text-2">{m}</p>)}</Section>}
      {!!agent?.freeUse.length && (
        <Section title="Free requests today">
          {agent.freeUse.map((f) => (
            <div key={f.model} className="mb-2">
              <div className="mb-1 flex justify-between gap-2 text-xs"><span className="truncate text-text-2">{f.model}</span><span className="shrink-0 tabular-nums">{f.used} of {f.limit}</span></div>
              <div className="h-1 overflow-hidden rounded-full bg-text/12"><div className={cn('h-full rounded-full', f.used / f.limit >= 0.85 ? 'bg-warn' : 'bg-primary')} style={{ width: `${Math.min(100, (f.used / f.limit) * 100)}%` }} /></div>
            </div>
          ))}
          <p className="text-xs text-text-3">Counted by NeuroDesk. Use of the same key elsewhere is not included. Starts again at {new Date(agent.freeUse[0]!.resetsAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.</p>
        </Section>
      )}
      {u && (
        <Section title={`Usage reported by ${agent?.name}`}>
          {u.contextWindow && u.contextUsed !== undefined && (
            <div className="mb-2">
              <div className="mb-1 flex justify-between text-xs"><span className="text-text-2">Context</span><span className="tabular-nums">{compact(u.contextUsed)} of {compact(u.contextWindow)}</span></div>
              <div className="h-1 overflow-hidden rounded-full bg-text/12"><div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${Math.min(100, (u.contextUsed / u.contextWindow) * 100)}%` }} /></div>
            </div>
          )}
          <dl className="grid grid-cols-2 gap-y-0.5 text-xs [&>dd]:text-right [&>dd]:tabular-nums [&>dt]:text-text-2">
            {u.inputTokens > 0 && <><dt>Input tokens</dt><dd>{compact(u.inputTokens)}</dd></>}
            {u.outputTokens > 0 && <><dt>Output tokens</dt><dd>{compact(u.outputTokens)}</dd></>}
            {!!u.cachedTokens && <><dt>From cache</dt><dd>{compact(u.cachedTokens)}</dd></>}
          </dl>
        </Section>
      )}
    </div>
  )
}
