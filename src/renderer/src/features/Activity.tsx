import { Pin } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { Conversation } from '@shared/types'
import { Approval } from '@/components/Approval'
import { Environment } from '@/components/Environment'
import { AgentGlyph } from '@/components/marks'
import { Step, useClock } from '@/components/Steps'
import { ConfirmProvider, Empty, IconButton, TipProvider } from '@/components/ui'
import { api, on } from '@/lib/api'
import { useApplyTheme } from '@/lib/theme'
import { cn, duration } from '@/lib/utils'
import { useApp } from '@/state/app'
import { useChat, useChats } from '@/state/chat'
import { isLiveStep } from '@/state/live'
import Live from './Live'

/** The whole of the separate window: what one agent is doing, from its own reports. */
export default function Activity({ first }: { first: string }) {
  useApplyTheme()
  const [target, setTarget] = useState(first)
  const [conversation, setConversation] = useState<Conversation | null>(null)
  const [onTop, setOnTop] = useState(false)
  useEffect(() => on('activity:target', ({ conversationId }) => setTarget(conversationId)), [])
  useEffect(() => {
    const load = async (): Promise<void> => {
      const [info, settings, agents, approvals] = await Promise.all([api('app:info'), api('settings:get'), api('agents:list'), api('approvals:list')])
      // Files belong in the main window.
      useApp.setState({ info, settings, agents, approvals, ready: true, openFile: (path) => void api('activity:file', path) })
    }
    void load()
    const again = (): void => void api('settings:get').then((settings) => useApp.setState({ settings }))
    window.addEventListener('focus', again)
    return () => window.removeEventListener('focus', again)
  }, [])
  useEffect(() => {
    const show = (c: Conversation): void => {
      setConversation(c)
      // The colours follow the agent of this conversation.
      useApp.setState({ conversations: [c], chatId: c.id })
    }
    void useChats.getState().load(target)
    void api('conversations:get', target).then(show).catch(() => setConversation(null))
    return on('conversation:upsert', (c) => { if (c.id === target) show(c) })
  }, [target])
  return (
    <TipProvider delayDuration={450}>
      <ConfirmProvider>
        <Environment />
        <main className="flex h-full flex-col">
          <Head conversation={conversation} onTop={onTop} pin={() => { setOnTop(!onTop); void api('activity:pin', !onTop) }} />
          <Work key={target} conversationId={target} />
        </main>
      </ConfirmProvider>
    </TipProvider>
  )
}

function Head({ conversation: c, onTop, pin }: { conversation: Conversation | null; onTop: boolean; pin: () => void }) {
  const chat = useChat(c?.id ?? null)
  const agent = useApp((s) => s.agents.find((a) => a.id === c?.agentId)?.name)
  const asking = useApp((s) => s.approvals.some((a) => a.conversationId === c?.id))
  const now = useClock(chat.runningSince !== null)
  const current = chat.events.findLast((e) => e.status === 'running')
  const state = chat.runningSince === null ? 'Not working on anything now' : asking ? 'Waiting for your approval' : (current?.title ?? chat.waiting ?? 'Working')
  return (
    <header className="flex shrink-0 items-center gap-3 border-b border-line px-4 py-3">
      {c && <AgentGlyph id={c.agentId} size={30} className={chat.runningSince ? 'animate-breathe' : ''} />}
      <div className="min-w-0 flex-1">
        <h1 className="truncate font-semibold">{agent ?? 'Agent'}{c && <span className="ml-2 font-normal text-text-3">{c.title}</span>}</h1>
        <p role="status" className={cn('truncate text-text-2', asking && 'text-warn')}>{state}{chat.runningSince !== null && <span className="ml-2 text-text-3 tabular-nums">{duration(Math.max(0, now - chat.runningSince))}</span>}</p>
      </div>
      <IconButton label={onTop ? 'Let other windows cover this one' : 'Keep this window in front'} active={onTop} onClick={pin}><Pin size={15} /></IconButton>
    </header>
  )
}

function Work({ conversationId }: { conversationId: string }) {
  const chat = useChat(conversationId)
  const all = useApp((s) => s.approvals)
  const steps = useMemo(() => {
    const turn = chat.events.findLast((e) => e.turnId)?.turnId
    return chat.events.filter((e) => e.turnId === turn && e.kind !== 'prompt')
  }, [chat.events])
  const approvals = all.filter((a) => a.conversationId === conversationId)
  if (!chat.loaded) return null
  if (steps.length === 0) return <Empty icon={null} title={chat.runningSince ? 'Starting' : 'Nothing yet'}>Each file, command and search appears here as the agent reports it.</Empty>
  const live = chat.events.some(isLiveStep)
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {chat.plan.length > 0 && <ol aria-label="Plan" className="flex shrink-0 flex-wrap gap-x-4 gap-y-1 border-b border-line px-4 py-2 text-xs">{chat.plan.map((p, i) => <li key={i} className={cn(p.status === 'done' ? 'text-text-3 line-through' : p.status === 'running' ? 'text-accent-text' : 'text-text-2')}>{i + 1}. {p.text}</li>)}</ol>}
      <section aria-label="Steps" className={cn('min-h-0 overflow-y-auto px-4 py-2', live ? 'max-h-[38%] shrink-0' : 'flex-1')} ref={(box) => { if (box) box.scrollTop = box.scrollHeight }}>{steps.map((e) => <Step key={e.id} event={e} />)}</section>
      {approvals.length > 0 && <div className="max-h-[50%] shrink-0 space-y-2 overflow-y-auto border-t border-line p-3">{approvals.map((a) => <Approval key={a.id} request={a} />)}</div>}
      {live && <section aria-label="Files and commands" className="min-h-0 flex-1 border-t border-line"><Live conversationId={conversationId} /></section>}
    </div>
  )
}
