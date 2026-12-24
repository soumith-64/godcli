import { ArrowDown, ArrowRight, ExternalLink, FilePen, FileText, ListPlus, RefreshCcwDot, Undo2 } from 'lucide-react'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ActivityEvent, FileChange, Message } from '@shared/types'
import { api, errorText } from '@/lib/api'
import { basename, checklist, dirname, duration } from '@/lib/utils'
import { useApp } from '@/state/app'
import { useChat, useChats } from '@/state/chat'
import { isLiveStep, showLive } from '@/state/live'
import { Approval } from '@/components/Approval'
import { Composer } from '@/components/Composer'
import { CopyBar } from '@/components/CopyBar'
import { Flurry } from '@/components/Flurry'
import { Markdown } from '@/components/Markdown'
import { AgentGlyph, FileGlyph } from '@/components/marks'
import { Notes } from '@/components/Notes'
import { Steps, useClock } from '@/components/Steps'
import { WatchWindow } from '@/components/WatchWindow'
import { Button, Dialog, IconButton } from '@/components/ui'
import { useRevert } from './changes'

const NONE: never[] = []

export default function Chat({ conversationId }: { conversationId: string }) {
  const conversation = useApp((s) => s.conversations.find((c) => c.id === conversationId))
  const allApprovals = useApp((s) => s.approvals)
  const approvals = allApprovals.filter((a) => a.conversationId === conversationId)
  const chat = useChat(conversationId)
  const scroller = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const [away, setAway] = useState(false)
  const stick = useRef(true)

  useEffect(() => { void useChats.getState().load(conversationId) }, [conversationId])
  const eventsByTurn = useMemo(() => Map.groupBy(chat.events, (e) => e.turnId ?? ''), [chat.events])
  const changesByTurn = useMemo(() => Map.groupBy(chat.changes, (c) => c.turnId), [chat.changes])
  // Steps that brought a separate copy into the project belong to no message.
  const applied = useMemo(() => [...changesByTurn].filter(([turn]) => !chat.messages.some((m) => m.turnId === turn)).map(([, list]) => list).toReversed(), [changesByTurn, chat.messages])

  // Follow new text unless the person has scrolled up to read.
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el || !content.current) return
    const follow = (): void => { if (stick.current) el.scrollTop = el.scrollHeight }
    const observer = new ResizeObserver(follow)
    observer.observe(content.current)
    follow()
    return () => observer.disconnect()
  }, [chat.loaded])
  const scrolled = (): void => {
    const el = scroller.current!
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
    setAway(!stick.current)
  }
  const earlier = async (): Promise<void> => {
    const el = scroller.current!
    const fromEnd = el.scrollHeight - el.scrollTop
    await useChats.getState().loadEarlier(conversationId)
    requestAnimationFrame(() => (el.scrollTop = el.scrollHeight - fromEnd))
  }

  if (!conversation) return null
  return (
    <div className="isolate flex h-full flex-col">
      <div className="relative min-h-0 flex-1">
        <Flurry busy={chat.runningSince !== null} />
        <div ref={scroller} onScroll={scrolled} className="h-full overflow-y-auto">
          <div ref={content} className="mx-auto max-w-[780px] px-6 pt-7 pb-8">
            {chat.hasEarlier && <div className="mb-6 text-center"><Button size="sm" onClick={() => void earlier()}>Show earlier messages</Button></div>}
            {chat.loaded && chat.messages.length === 0 && <Fresh agentId={conversation.agentId} />}
            {chat.messages.map((m) => <Entry key={m.id} message={m} events={(m.role === 'assistant' && m.turnId && eventsByTurn.get(m.turnId)) || NONE} changes={(m.role === 'assistant' && m.turnId && changesByTurn.get(m.turnId)) || NONE} />)}
            {!chat.hasEarlier && applied.map((list) => <Changes key={list[0]!.turnId} changes={list} applied />)}
          </div>
        </div>
        {away && <span className="absolute bottom-2 left-1/2 -translate-x-1/2"><IconButton label="Jump to the latest" side="top" className="size-8 rounded-full border border-line bg-raised shadow-lg" onClick={() => scroller.current!.scrollTo({ top: scroller.current!.scrollHeight, behavior: 'smooth' })}><ArrowDown size={15} /></IconButton></span>}
      </div>
      <div className="mx-auto w-full max-w-[804px] space-y-2.5 px-3 pb-3">
        {approvals.map((a) => <Approval key={a.id} request={a} />)}
        {conversation.workspace && <CopyBar conversationId={conversation.id} />}
        <Composer key={conversation.id} conversation={conversation} />
      </div>
    </div>
  )
}

function Fresh({ agentId }: { agentId: string }) {
  const agent = useApp((s) => s.agents.find((a) => a.id === agentId))
  const project = useApp((s) => s.project)
  return (
    <div className="pt-[12vh]">
      <AgentGlyph id={agentId} size={40} />
      <h1 className="mt-4 text-xl font-semibold tracking-[-0.01em]">Work on {project?.name} with {agent?.name ?? 'an agent'}</h1>
      {agent?.installed
        ? <p className="mt-1.5 max-w-[56ch] text-base text-text-2">{agent.auth === 'signed-out' ? agent.setup === 'key' ? `${agent.name} did not accept the saved key.` : `${agent.name} is installed but not signed in yet.` : 'Describe a change, ask about the code, or paste a screenshot. You can hand this conversation to another agent at any point.'}</p>
        : <p className="mt-1.5 max-w-[56ch] text-base text-text-2">{agent?.setup === 'key' ? `${agent.name} needs an API key before you can start.` : `${agent?.name ?? 'This agent'} is not installed on this computer yet.`}</p>}
      {(!agent?.installed || agent.auth === 'signed-out') && <Button className="mt-4" onClick={() => useApp.getState().openPage('agents')}>Set up agents<ArrowRight size={14} /></Button>}
    </div>
  )
}

const Entry = memo(function Entry({ message: m, events, changes }: { message: Message; events: ActivityEvent[]; changes: FileChange[] }) {
  const agent = useApp((s) => s.agents.find((a) => a.id === m.agentId)?.name ?? m.agentId ?? '')
  if (m.role === 'handover') {
    return (
      <details className="group my-8">
        <summary className="flex list-none items-center gap-3 text-xs text-text-3 [&::-webkit-details-marker]:hidden">
          <span className="h-px flex-1 bg-line" /><span className="flex items-center gap-2 rounded-full border border-line bg-raised px-3 py-1 text-text-2 group-hover:text-text"><AgentGlyph id={m.agentId!} size={15} />{agent} took over</span><span className="h-px flex-1 bg-line" />
        </summary>
        <div className="mt-4 rounded-lg border border-line bg-bg/40 p-4">{m.content ? <Markdown text={m.content} /> : <p className="text-text-3">No handover note was sent.</p>}</div>
      </details>
    )
  }
  if (m.role === 'user') {
    return (
      <div className="mt-7 mb-5 flex flex-col items-end first:mt-0">
        {m.attachments.length > 0 && <div className="mb-2 flex flex-wrap justify-end gap-2">{m.attachments.map((a) => (a.mime === 'text/plain' ? <AttachedDocument key={a.id} id={a.id} name={a.name} /> : <Attached key={a.id} id={a.id} name={a.name} />))}</div>}
        <Said text={m.content} />
      </div>
    )
  }
  const running = m.status === 'streaming'
  const error = events.find((e) => e.kind === 'error')
  return (
    <article className="mb-6 [content-visibility:auto] [contain-intrinsic-size:auto_160px]">
      <div className="mb-2 flex items-center gap-2 text-text-2"><AgentGlyph id={m.agentId!} size={20} /><span className="font-medium text-text">{agent}</span>{m.model && !running && <span className="text-xs text-text-3">{m.model}{m.firstWordMs != null && <span title="Time until the first word">, {(m.firstWordMs / 1000).toFixed(1)} s</span>}</span>}{running && <Working message={m} events={events} />}</div>
      <Steps events={events} running={running} />
      {(running || events.some(isLiveStep)) && <Watch conversationId={m.conversationId} running={running} steps={events.some(isLiveStep)} />}
      {m.content && <Markdown text={m.content} />}
      {error?.detail.handedTo && <p className="mt-2 flex items-center gap-1.5 text-text-3"><RefreshCcwDot size={13} />{error.title}, so {error.detail.handedTo} carried on.</p>}
      {error && !error.detail.handedTo && (
        <div role="alert" className="mt-3 rounded-lg border border-danger/40 bg-danger/8 p-3">
          <p className="font-medium">{error.title}</p>
          <p className="selectable mt-0.5 [overflow-wrap:anywhere] whitespace-pre-wrap text-text-2">{error.detail.text ?? error.detail.output}</p>
          {(error.detail.problem === 'key' || error.detail.problem === 'signin') && <Button className="mt-3" onClick={() => useApp.getState().openPage('agents')}>Open Agents<ArrowRight size={14} /></Button>}
          {error.detail.output && error.detail.text && error.detail.output !== error.detail.text && <details className="mt-2 text-xs text-text-3"><summary className="cursor-pointer hover:text-text">Technical details</summary><p className="selectable mt-1 font-mono [overflow-wrap:anywhere] whitespace-pre-wrap">{error.detail.output}</p></details>}
          {error.detail.freeLimitOver && <FreeLimitOver conversationId={m.conversationId} />}
        </div>
      )}
      {m.status === 'cancelled' && <p className="mt-2 text-text-3">Stopped before it finished.</p>}
      {!running && <Notes events={events} agentId={m.agentId!} />}
      {m.status === 'complete' && <AddTasks text={m.content} />}
      {changes.length > 0 && <Changes changes={changes} />}
    </article>
  )
})

/** Ways to carry on once Google's free requests are gone. Nothing is charged unless the person adds balance themselves. */
function FreeLimitOver({ conversationId }: { conversationId: string }) {
  const freeLimit = useApp((s) => s.settings.freeLimit)
  const other = useApp((s) => s.agents.find((a) => a.installed && a.auth !== 'signed-out' && a.id !== 'gemini-api')?.id)
  if (!freeLimit.on) return <p className="mt-2 text-text-2">The free limit is off. Send your message again.</p>
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      <Button variant="primary" onClick={() => void api('app:openExternal', 'https://aistudio.google.com/api-keys')}>Add balance<ExternalLink size={13} /></Button>
      <Button onClick={() => void useApp.getState().setSettings({ freeLimit: { ...freeLimit, on: false } })}>I have added balance</Button>
      {other && <Button variant="ghost" onClick={() => useApp.setState({ switching: { conversationId, agentId: other } })}>Switch agent</Button>}
    </div>
  )
}

/** Long messages are folded, so a pasted log does not push the answer out of view. */
function Said({ text }: { text: string }) {
  const long = text.length > 1500 || text.split('\n').length > 18
  const [open, setOpen] = useState(false)
  return (
    <div className="selectable max-w-[86%] rounded-xl rounded-br-sm bg-primary/14 px-4 py-2.5 text-base [overflow-wrap:anywhere] whitespace-pre-wrap">
      <div className={long && !open ? 'line-clamp-[12]' : ''}>{text}</div>
      {long && <button type="button" aria-expanded={open} className="mt-1.5 text-sm text-accent-text hover:underline" onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Show all'}</button>}
    </div>
  )
}

/** Offers to turn an agent's checklist into tasks. */
function AddTasks({ text }: { text: string }) {
  const items = useMemo(() => checklist(text), [text])
  const [added, setAdded] = useState(false)
  const project = useApp((s) => s.project)
  if (items.length < 2 || !project) return null
  const add = async (): Promise<void> => {
    try {
      for (const title of items) await api('tasks:create', project.id, { title, description: '', priority: 'normal' })
      setAdded(true)
    } catch (e) {
      useApp.getState().notify('error', errorText(e))
    }
  }
  return <Button size="sm" className="mt-3" onClick={() => (added ? useApp.getState().openPage('tasks') : void add())}><ListPlus size={13} />{added ? 'Added. Open tasks' : `Add ${items.length} tasks`}</Button>
}

function Working({ message: m, events }: { message: Message; events: ActivityEvent[] }) {
  const since = m.createdAt
  const waiting = useChat(m.conversationId).waiting
  const now = useClock(true)
  const current = events.findLast((e) => e.status === 'running' || e.status === 'waiting')
  return <span role="status" className="flex min-w-0 items-center gap-2 text-text-3"><span className="size-1.5 animate-pulse rounded-full bg-accent" /><span className="truncate">{current ? (current.status === 'waiting' ? 'Waiting for your approval' : current.title) : (waiting ?? 'Working')}</span><span className="tabular-nums">{duration(Math.max(0, now - since))}</span></span>
}

/** Opens the agent's files and commands beside the conversation. */
function Watch({ conversationId, running, steps }: { conversationId: string; running: boolean; steps: boolean }) {
  const open = useApp((s) => s.splitTab === `live:${conversationId}`)
  return (
    <div className="mb-3 flex flex-wrap gap-2 empty:hidden">
      {steps && !open && <Button size="sm" onClick={() => showLive(conversationId)}><FilePen size={13} />{running ? 'Watch files and commands' : 'Show files and commands'}</Button>}
      {running && <WatchWindow conversationId={conversationId} />}
    </div>
  )
}

function AttachedDocument({ id, name }: { id: string; name: string }) {
  const [text, setText] = useState<string | null>(null)
  const show = async (): Promise<void> => {
    const url = await api('conversations:attachment', id).catch(() => null)
    if (!url) useApp.getState().notify('info', 'This document was deleted.')
    else setText(new TextDecoder().decode(Uint8Array.from(atob(url.split(',')[1]!), (c) => c.charCodeAt(0))))
  }
  return (
    <>
      <button type="button" aria-label={`View the text of ${name}`} onClick={() => void show()} className="flex h-8 max-w-64 items-center gap-1.5 rounded-lg border border-line bg-raised px-2.5 text-text-2 hover:text-text"><FileText size={14} className="shrink-0" /><span className="truncate">{name}</span></button>
      <Dialog wide open={text !== null} onClose={() => setText(null)} title={name} description="The text that was sent to the agent."><pre className="selectable font-mono text-xs whitespace-pre-wrap">{text}</pre></Dialog>
    </>
  )
}

function Attached({ id, name }: { id: string; name: string }) {
  const [src, setSrc] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => { void api('conversations:attachment', id).then(setSrc).catch(() => {}) }, [id])
  if (!src) return <span className="rounded-md border border-line px-2 py-1 text-xs text-text-3">{name}</span>
  return (
    <>
      <button type="button" aria-label={`View ${name}`} onClick={() => setOpen(true)} className="overflow-hidden rounded-lg border border-line"><img src={src} alt={name} className="max-h-40 max-w-64 object-cover" /></button>
      {open && <button type="button" autoFocus aria-label="Close image" className="fixed inset-0 z-[60] grid place-items-center bg-black/75 p-10" onClick={() => setOpen(false)} onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false) }}><img src={src} alt={name} className="max-h-full max-w-full rounded-lg object-contain" /></button>}
    </>
  )
}

function Changes({ changes, applied = false }: { changes: FileChange[]; applied?: boolean }) {
  const revert = useRevert()
  return (
    <section aria-label="Changed files" className="mt-4 overflow-hidden rounded-lg border border-line bg-bg/35">
      <h3 className="border-b border-line px-3 py-1.5 text-xs text-text-2">{changes.length} {changes.length === 1 ? 'file' : 'files'} {applied ? 'applied to the project' : changes[0]!.inCopy ? 'changed in the separate copy' : 'changed during this turn'}</h3>
      {changes.slice(0, 100).map((c) => (
        <div key={c.id} className="group flex items-center pr-1.5 hover:bg-text/5">
          <button type="button" className="flex h-8 min-w-0 flex-1 items-center gap-2 pl-3 text-left" onClick={() => useApp.getState().open({ id: `diff:${c.id}`, type: 'diff', title: basename(c.path), source: { change: c.id } })}>
            <FileGlyph path={c.path} /><span className={c.reverted ? 'shrink-0 text-text-3 line-through' : 'shrink-0'}>{basename(c.path)}</span><span className="min-w-0 flex-1 truncate text-xs text-text-3">{dirname(c.path)}</span>
            <span className="text-xs text-text-3">{c.reverted ? 'undone' : c.kind === 'modified' ? '' : c.kind}</span>
            <span className="font-mono text-xs text-ok tabular-nums">+{c.additions}</span>{c.deletions > 0 && <span className="font-mono text-xs text-danger tabular-nums">-{c.deletions}</span>}
          </button>
          <IconButton label="Undo this change" disabled={c.reverted} onClick={() => void revert(c)} className="ml-1.5 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 disabled:opacity-0"><Undo2 size={13} /></IconButton>
        </div>
      ))}
    </section>
  )
}
