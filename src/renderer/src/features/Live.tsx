import hljs from 'highlight.js/lib/common'
import { FilePen, Globe, SquareTerminal } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ActivityEvent } from '@shared/types'
import { Button, Empty } from '@/components/ui'
import { FileGlyph } from '@/components/marks'
import { basename, cn } from '@/lib/utils'
import { useApp } from '@/state/app'
import { useChat, useChats } from '@/state/chat'
import { isLiveStep } from '@/state/live'
import { isPage, previewFile } from '@/state/preview'

const label = (e: ActivityEvent): string => (e.kind === 'edit' ? (e.detail.files ?? []).map(basename).join(', ') || e.title : (e.detail.command ?? e.title))

/** What the agent is writing and running, from its own reports. Follows the newest step until the person picks one. */
export default function Live({ conversationId }: { conversationId: string }) {
  const chat = useChat(conversationId)
  const [picked, setPicked] = useState<string | null>(null)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => { void useChats.getState().load(conversationId) }, [conversationId])
  const steps = useMemo(() => chat.events.filter(isLiveStep).slice(-40), [chat.events])
  const shown = steps.find((e) => e.id === picked) ?? steps.at(-1)
  useEffect(() => { list.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [shown?.id])
  if (!shown) return <Empty icon={<FilePen size={20} />} title="Nothing yet">Files and commands appear here as the agent writes and runs them.</Empty>
  return (
    <div className="flex h-full flex-col">
      <div ref={list} role="group" aria-label="Files and commands" className="flex h-9 shrink-0 items-center gap-1 overflow-x-auto border-b border-line px-1.5 [scrollbar-width:none]">
        {steps.map((e) => (
          <button key={e.id} type="button" aria-pressed={e.id === shown.id} title={label(e)} onClick={() => setPicked(e.id === steps.at(-1)!.id ? null : e.id)} className={cn('flex h-6 max-w-44 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs text-text-2 hover:text-text', e.id === shown.id && 'bg-primary/16 text-text')}>
            {e.kind === 'edit' ? <FileGlyph path={e.detail.files?.[0] ?? ''} /> : <SquareTerminal size={13} className="shrink-0" />}<span className="truncate">{label(e)}</span>
          </button>
        ))}
      </div>
      {shown.kind === 'edit' ? <Written key={shown.id} event={shown} /> : <Ran key={shown.id} event={shown} />}
    </div>
  )
}

function Written({ event: e }: { event: ActivityEvent }) {
  const asking = useApp((s) => s.approvals.some((a) => a.conversationId === e.conversationId && a.kind === 'edit'))
  const inCopy = useApp((s) => s.conversations.find((c) => c.id === e.conversationId)?.workspace != null)
  const { text, whole } = e.detail.change!
  const path = e.detail.files?.[0] ?? ''
  const language = /\.(\w+)$/.exec(path)?.[1]
  // highlight.js escapes its input, so its output is safe to insert.
  const html = useMemo(() => (whole && language && hljs.getLanguage(language) && text.length < 60_000 ? hljs.highlight(text, { language }).value : null), [text, whole, language])
  const [state, tone] = e.status === 'running' ? (asking ? ['Proposed. Not saved until you approve', 'text-warn'] : ['Saving', 'text-text-2']) : e.status === 'done' ? ['Saved', 'text-ok'] : ['Not saved', 'text-danger']
  const lines = text.split('\n')
  return (
    <>
      <div className="flex min-h-8 shrink-0 items-center gap-2 border-b border-line px-3 text-xs">
        <span className="min-w-0 flex-1 truncate font-mono text-text-2" title={path}>{path}</span><span role="status" className={tone}>{state}</span>
        {e.status === 'done' && !inCopy && <Button size="sm" variant="ghost" onClick={() => useApp.getState().openFile(path)}>Open file</Button>}
        {e.status === 'done' && !inCopy && isPage(path) && <Button size="sm" onClick={() => previewFile(path)}><Globe size={13} />Preview</Button>}
      </div>
      <div tabIndex={0} role="region" aria-label={`Text of ${basename(path)}`} className="min-h-0 flex-1 overflow-auto">
        <pre className="selectable flex min-w-max p-3 font-mono text-[12.5px] leading-5">
          {whole && <span aria-hidden className="mr-4 shrink-0 text-right text-text-3 select-none">{lines.map((_, i) => i + 1).join('\n')}</span>}
          {html ? <code dangerouslySetInnerHTML={{ __html: html }} /> : whole ? <code>{text}</code> : <code>{lines.map((l, i) => <span key={i} className={cn('block min-h-5', l.startsWith('+') && 'text-ok', l.startsWith('-') && 'text-danger')}>{l}</span>)}</code>}
        </pre>
      </div>
    </>
  )
}

function Ran({ event: e }: { event: ActivityEvent }) {
  const box = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const asking = useApp((s) => s.approvals.some((a) => a.conversationId === e.conversationId && a.kind === 'command'))
  const { command = e.title, output = '', exitCode } = e.detail
  useLayoutEffect(() => { if (stick.current && box.current) box.current.scrollTop = box.current.scrollHeight }, [output])
  const [state, tone] = e.status === 'running' ? (asking ? ['Not run until you approve', 'text-warn'] : ['Running', 'text-text-2']) : e.status === 'done' ? ['Finished', 'text-ok'] : e.status === 'cancelled' ? ['Stopped', 'text-text-2'] : [exitCode ? `Failed with code ${exitCode}` : 'Failed or not run', 'text-danger']
  return (
    <>
      <div className="flex min-h-8 shrink-0 items-center gap-2 border-b border-line px-3 text-xs"><span className="flex-1 text-text-2">Command run by the agent</span><span role="status" className={tone}>{state}</span></div>
      <div ref={box} tabIndex={0} role="region" aria-label="Command output" onScroll={(x) => { const b = x.currentTarget; stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 40 }} className="min-h-0 flex-1 overflow-auto bg-bg/55">
        <pre className="selectable p-3 font-mono text-[12.5px] leading-5 [overflow-wrap:anywhere] whitespace-pre-wrap"><span className="text-accent-text">$ </span>{command}{output && `\n${output}`}</pre>
      </div>
    </>
  )
}
