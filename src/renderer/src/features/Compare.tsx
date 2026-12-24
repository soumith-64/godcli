import { ArrowRight, Columns3 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Conversation } from '@shared/types'
import { api, errorText } from '@/lib/api'
import { ago, cn } from '@/lib/utils'
import { useApp } from '@/state/app'
import { useChat, useChats } from '@/state/chat'
import { Approval } from '@/components/Approval'
import { CopyBar } from '@/components/CopyBar'
import { Markdown } from '@/components/Markdown'
import { AgentGlyph } from '@/components/marks'
import { Steps } from '@/components/Steps'
import { Button, Empty, Page } from '@/components/ui'

const groupsOf = (conversations: Conversation[]): [string, Conversation[]][] => [...Map.groupBy(conversations.filter((c) => c.groupId), (c) => c.groupId!)]

/** Starts the same task with several agents, and lists the comparisons made before. */
export default function Compare() {
  const project = useApp((s) => s.project)
  const agents = useApp((s) => s.agents)
  const conversations = useApp((s) => s.conversations)
  const ready = agents.filter((a) => a.installed && a.auth !== 'signed-out')
  // Local models cost nothing, so several of them can take part. Any other agent takes part once, with its own choice of model.
  const entries = ready.flatMap((a) => (a.id === 'ollama' && a.models.length > 0 ? a.models.map((m) => ({ key: `${a.id} ${m.id}`, agentId: a.id, model: m.id as string | null, name: m.name })) : [{ key: a.id, agentId: a.id, model: null, name: a.name }]))
  const [picked, setChosen] = useState<string[]>(() => entries.slice(0, 2).map((e) => e.key))
  const chosen = picked.filter((k) => entries.some((e) => e.key === k))
  const [prompt, setPrompt] = useState('')
  const [starting, setStarting] = useState(false)
  if (!project) return <Empty icon={null} title="Open a project to compare agents" />
  const start = async (): Promise<void> => {
    setStarting(true)
    try {
      const made = await api('conversations:compare', project.id, prompt.trim(), entries.filter((e) => chosen.includes(e.key)).map(({ agentId, model }) => ({ agentId, model })))
      useApp.setState((s) => ({ conversations: [...made, ...s.conversations.filter((c) => !made.some((m) => m.id === c.id))] }))
      setPrompt('')
      useApp.getState().openCompare(made[0]!.groupId!)
    } catch (e) {
      useApp.getState().notify('error', errorText(e))
    } finally {
      setStarting(false)
    }
  }
  return (
    <Page title="Compare agents" description="Give one task to several agents at once. Each works in its own copy of the project, so nothing changes until you apply the answer you like.">
      <form onSubmit={(e) => { e.preventDefault(); void start() }}>
        <textarea aria-label="Task" rows={4} className="field text-base" placeholder="What should they all do?" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <fieldset className="mt-3 flex flex-wrap items-center gap-2">
          <legend className="sr-only">Agents</legend>
          {entries.map((a) => {
            const on = chosen.includes(a.key)
            return <button key={a.key} type="button" role="checkbox" aria-checked={on} disabled={!on && chosen.length >= 4} onClick={() => setChosen(on ? chosen.filter((x) => x !== a.key) : [...chosen, a.key])} className={cn('flex h-8 items-center gap-2 rounded-lg border border-line px-2.5 disabled:opacity-45', on && 'border-primary bg-primary/14')}><AgentGlyph id={a.agentId} size={17} />{a.name}</button>
          })}
          {ready.length === 0 && <span className="text-text-2">No agent is set up yet.</span>}
          <span className="flex-1" />
          {ready.length === 0 ? <Button onClick={() => useApp.getState().openPage('agents')}>Set up agents<ArrowRight size={14} /></Button> : <Button type="submit" variant="primary" disabled={starting || !prompt.trim() || chosen.length === 0}>{starting ? 'Making copies…' : `Start ${chosen.length === 1 ? 'one agent' : `${chosen.length} agents`}`}</Button>}
        </fieldset>
        <p className="mt-2 text-text-3">Each agent uses its own plan or key, so this costs as much as asking them one by one. Local models are free and answer one after another, so they do not fill the memory together. Files your project ignores, such as .env, are not copied.</p>
      </form>
      {groupsOf(conversations).length > 0 && (
        <section className="mt-9"><h2 className="mb-1 font-semibold">Earlier comparisons</h2>
          {groupsOf(conversations).map(([id, list]) => <button key={id} type="button" className="row h-9" onClick={() => useApp.getState().openCompare(id)}><Columns3 size={14} className="text-text-3" /><span className="flex-1 truncate">{list[0]!.title}</span><span className="flex gap-1">{list.map((c) => <AgentGlyph key={c.id} id={c.agentId} size={16} />)}</span><span className="w-20 text-right text-xs text-text-3">{ago(list[0]!.updatedAt)}</span></button>)}
        </section>
      )}
    </Page>
  )
}

export function Comparison({ groupId }: { groupId: string }) {
  const conversations = useApp((s) => s.conversations)
  // In the order they were started, so columns do not jump when one of them finishes.
  const list = conversations.filter((c) => c.groupId === groupId).toSorted((a, b) => a.createdAt - b.createdAt)
  if (list.length === 0) return <Empty icon={null} title="These conversations were deleted" />
  return <div className="flex h-full overflow-x-auto">{list.map((c) => <Column key={c.id} conversation={c} />)}</div>
}

function Column({ conversation: c }: { conversation: Conversation }) {
  const name = useApp((s) => s.agents.find((a) => a.id === c.agentId)?.name ?? c.agentId)
  const agent = c.agentId === 'ollama' && c.model ? c.model : name
  const approvals = useApp((s) => s.approvals)
  const chat = useChat(c.id)
  useEffect(() => { void useChats.getState().load(c.id) }, [c.id])
  const answer = chat.messages.findLast((m) => m.role === 'assistant')
  const events = chat.events.filter((e) => e.turnId === answer?.turnId)
  const error = events.find((e) => e.kind === 'error')
  const running = chat.runningSince !== null
  return (
    <section aria-label={agent} className="flex min-w-[340px] flex-1 flex-col border-r border-line last:border-r-0">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-3"><AgentGlyph id={c.agentId} size={20} /><h2 className="font-semibold">{agent}</h2><span role="status" className="text-xs text-text-3">{running ? 'Working' : answer?.status === 'error' ? 'Stopped' : answer?.status === 'complete' ? 'Finished' : ''}</span><span className="flex-1" /><Button size="sm" variant="ghost" onClick={() => useApp.getState().openChat(c.id)}>Open<ArrowRight size={13} /></Button></header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <Steps events={events} running={running} />
        {answer?.content && <Markdown text={answer.content} />}
        {error && <p role="alert" className="selectable mt-2 [overflow-wrap:anywhere] whitespace-pre-wrap text-danger">{error.title}. {error.detail.output}</p>}
      </div>
      <div className="space-y-2 p-2.5">{approvals.filter((a) => a.conversationId === c.id).map((a) => <Approval key={a.id} request={a} />)}{c.workspace && <CopyBar conversationId={c.id} open />}</div>
    </section>
  )
}
