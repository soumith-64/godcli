import { ArrowUp, ChevronDown, ImagePlus, Lock, LockOpen, ShieldQuestion, Square, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type ReactNode } from 'react'
import type { Conversation, PendingAttachment, PermissionProfile } from '@shared/types'
import { api } from '@/lib/api'
import { bytes, cn, fuzzy } from '@/lib/utils'
import { useApp } from '@/state/app'
import { useChat, useChats } from '@/state/chat'
import { AgentGlyph, missingText } from './marks'
import { IconButton, Menu } from './ui'

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
const MAX_IMAGE = 5_000_000
const MAX_TEXT = 200_000

const TEMPLATES: [string, string][] = [
  ['explain', 'Explain how this project is organised and where to start reading.'], ['review', 'Review the uncommitted changes in this project. List problems by severity. Do not edit anything.'],
  ['test', 'Run the test suite, then fix any failures at their cause.'], ['fix', 'Find and fix this problem:\n\n'], ['plan', 'Write a short plan for the following, and wait for my go-ahead before editing:\n\n'], ['docs', 'Update the documentation so it matches the current code.']
]
export const PERMISSIONS: Record<PermissionProfile, { label: string; hint: string; icon: ReactNode }> = {
  'read-only': { label: 'Read only', hint: 'Can look, cannot change anything', icon: <Lock size={13} /> },
  manual: { label: 'Ask first', hint: 'Asks before edits and commands', icon: <ShieldQuestion size={13} /> },
  automatic: { label: 'Automatic', hint: 'Edits and runs routine commands; asks when risky', icon: <LockOpen size={13} /> }
}

const Pick = ({ children, label }: { children: ReactNode; label: string }) => <button type="button" aria-label={label} className="flex h-7 max-w-44 items-center gap-1.5 rounded-md px-2 text-xs text-text-2 hover:bg-text/8 hover:text-text">{children}<ChevronDown size={12} className="shrink-0 text-text-3" /></button>

const toBase64 = (file: File): Promise<string> => new Promise((done, fail) => {
  const reader = new FileReader()
  reader.onload = () => done((reader.result as string).split(',')[1]!)
  reader.onerror = () => fail(reader.error)
  reader.readAsDataURL(file)
})

type Suggestion = { insert: string; label: string; hint?: string }

export function Composer({ conversation: c }: { conversation: Conversation }) {
  const [text, setText] = useState(c.draft)
  const [images, setImages] = useState<(PendingAttachment & { size: number })[]>([])
  const [dropping, setDropping] = useState(false)
  const [caret, setCaret] = useState(0)
  const [choice, setChoice] = useState(0)
  const [dismissed, setDismissed] = useState(false)
  const [historyAt, setHistoryAt] = useState(-1)
  const area = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const chat = useChat(c.id)
  const agents = useApp((s) => s.agents)
  const files = useApp((s) => s.files)
  const agent = agents.find((a) => a.id === c.agentId)
  const model = agent?.models.find((m) => m.id === c.model)
  const efforts = (model ?? agent?.models[0])?.efforts ?? []
  const busy = chat.runningSince !== null

  // Grow with the text.
  useEffect(() => {
    const el = area.current!
    el.style.height = '0'
    el.style.height = `${Math.min(el.scrollHeight, 260)}px`
  }, [text])
  // Keep the draft across restarts.
  useEffect(() => {
    if (text === c.draft) return
    const timer = setTimeout(() => void useApp.getState().patchConversation(c.id, { draft: text }), 500)
    return () => clearTimeout(timer)
  }, [text, c.id, c.draft])
  useEffect(() => area.current?.focus(), [c.id])

  const token = /(^|\s)([@/])([^\s]*)$/.exec(text.slice(0, caret))
  const suggestions = useMemo<Suggestion[]>(() => {
    if (!token || dismissed) return []
    const [, , sigil, query] = token
    if (sigil === '/') return token.index === 0 && !token[1] ? TEMPLATES.filter(([n]) => n.startsWith(query!)).map(([n, body]) => ({ insert: body, label: `/${n}`, hint: body.split('\n')[0]! })) : []
    const folders = [...new Set(files.flatMap((f) => f.split('/').slice(0, -1).map((_, i, all) => `${all.slice(0, i + 1).join('/')}/`)))]
    return fuzzy(query!, [...files, ...folders], 8).map((f) => ({ insert: `@${f} `, label: f }))
  }, [token?.[0], token?.index, dismissed, files])
  useEffect(() => setChoice(0), [token?.[0]])

  const accept = (s: Suggestion): void => {
    const start = token!.index + token![1]!.length
    const next = text.slice(0, start) + s.insert + text.slice(caret)
    setText(next)
    const at = start + s.insert.length
    requestAnimationFrame(() => {
      area.current?.setSelectionRange(at, at)
      setCaret(at)
    })
  }

  const addFiles = async (list: File[]): Promise<void> => {
    const { notify } = useApp.getState()
    for (const file of list) {
      if (IMAGE_TYPES.includes(file.type)) {
        const supported = model?.supportsImages ?? agent?.capabilities.images
        if (!supported) notify('warn', `${model?.name ?? agent?.name} does not accept images, so ${file.name} was not attached.`)
        else if (file.size > MAX_IMAGE) notify('warn', `${file.name} is ${bytes(file.size)}. Images can be up to ${bytes(MAX_IMAGE)}.`)
        else {
          const data = await toBase64(file)
          setImages((now) => (now.length >= 10 ? now : [...now, { name: file.name || 'Pasted image.png', mime: file.type, data, size: file.size }]))
        }
        continue
      }
      const content = file.size <= MAX_TEXT ? await file.text() : null
      if (content === null) notify('warn', `${file.name} is too large to paste in. Put it in the project and refer to it with @.`)
      else if (content.includes('\0')) notify('warn', `${file.name} is not a text file or a supported image, so it was not attached.`)
      else setText((t) => `${t}${t && !t.endsWith('\n') ? '\n\n' : ''}${file.name}:\n\`\`\`\n${content}\n\`\`\`\n`)
    }
  }
  const paste = (e: ClipboardEvent): void => {
    const list = [...e.clipboardData.files]
    if (list.length === 0) return
    e.preventDefault()
    void addFiles(list)
  }
  const drop = (e: DragEvent): void => {
    e.preventDefault()
    setDropping(false)
    void addFiles([...e.dataTransfer.files])
  }

  const send = async (): Promise<void> => {
    const prompt = text.trim()
    if (!prompt || busy) return
    if (!agent?.installed) {
      useApp.getState().notify('warn', `${agent?.name ?? 'This agent'} is not set up yet. Choose another agent, or set it up on the Agents page.`)
      return
    }
    setText('')
    setImages([])
    setHistoryAt(-1)
    const attachments = images.map(({ name, mime, data }) => ({ name, mime, data }))
    if (!(await useChats.getState().send(c.id, prompt, attachments))) {
      setText(prompt)
      setImages(images)
    }
  }
  const stop = (): void => void api('agent:interrupt', c.id)

  const keyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.nativeEvent.isComposing) return
    if (suggestions.length > 0) {
      const move = { ArrowDown: 1, ArrowUp: -1 }[e.key]
      if (move) {
        e.preventDefault()
        setChoice((choice + move + suggestions.length) % suggestions.length)
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        accept(suggestions[choice] ?? suggestions[0]!)
        return
      }
      if (e.key === 'Escape') {
        setDismissed(true)
        return
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void send()
    } else if (e.key === 'Escape' && busy) stop()
    else if ((e.key === 'ArrowUp' && (!text || historyAt >= 0)) || (e.key === 'ArrowDown' && historyAt >= 0)) {
      const past = chat.messages.filter((m) => m.role === 'user').map((m) => m.content).toReversed()
      const at = Math.min(historyAt + (e.key === 'ArrowUp' ? 1 : -1), past.length - 1)
      e.preventDefault()
      setHistoryAt(at)
      setText(at >= 0 ? past[at]! : '')
    }
  }

  const started = chat.messages.length > 0
  const chooseAgent = (id: string): void => {
    if (id !== c.agentId) useApp.setState({ switching: { conversationId: c.id, agentId: id } })
  }
  return (
    <div className="relative">
      {suggestions.length > 0 && (
        <div role="listbox" aria-label="Suggestions" className="animate-pop absolute bottom-full left-0 z-20 mb-2 w-[min(460px,100%)] rounded-lg border border-line bg-raised p-1 shadow-xl">
          {suggestions.map((s, i) => (
            <button key={s.label} type="button" role="option" aria-selected={i === choice} onMouseDown={(e) => { e.preventDefault(); accept(s) }} onMouseEnter={() => setChoice(i)} className={cn('flex h-7 w-full items-center gap-2 rounded-md px-2 text-left', i === choice && 'bg-primary/18')}>
              <span className="shrink-0 truncate font-mono text-xs">{s.label}</span>{s.hint && <span className="truncate text-xs text-text-3">{s.hint}</span>}
            </button>
          ))}
        </div>
      )}
      <div className={cn('composer bg-raised/95 shadow-[0_10px_34px_-14px_rgb(0_0_0/0.55)]', dropping && 'ring-2 ring-accent')} data-busy={busy} onDragOver={(e) => { e.preventDefault(); setDropping(true) }} onDragLeave={() => setDropping(false)} onDrop={drop}>
        {images.length > 0 && (
          <div className="flex flex-wrap gap-2 px-3 pt-3">
            {images.map((img, i) => (
              <figure key={i} className="group relative overflow-hidden rounded-md border border-line">
                <img src={`data:${img.mime};base64,${img.data}`} alt={img.name} className="h-16 w-20 object-cover" />
                <figcaption className="absolute inset-x-0 bottom-0 truncate bg-black/65 px-1 text-[10px] text-white">{bytes(img.size)}</figcaption>
                <button type="button" aria-label={`Remove ${img.name}`} onClick={() => setImages(images.toSpliced(i, 1))} className="absolute top-0.5 right-0.5 grid size-5 place-items-center rounded bg-black/65 text-white"><X size={12} /></button>
              </figure>
            ))}
          </div>
        )}
        <textarea
          ref={area} value={text} rows={1} aria-label="Message" placeholder={busy ? `${agent?.name} is working. You can write the next message now.` : 'What should we work on? @ for files, / for templates'}
          onChange={(e) => { setText(e.target.value); setCaret(e.target.selectionStart); setDismissed(false); setHistoryAt(-1) }} onSelect={(e) => setCaret(e.currentTarget.selectionStart)} onKeyDown={keyDown} onPaste={paste}
          className="block max-h-[260px] min-h-11 w-full resize-none bg-transparent px-4 pt-3 pb-1 text-base"
        />
        <div className="flex items-center gap-0.5 px-2 pb-2">
          <Menu header={started ? 'Hand over to' : 'Agent'} trigger={<span><Pick label="Agent"><AgentGlyph id={c.agentId} size={15} /><span className="truncate">{agent?.name ?? c.agentId}</span></Pick></span>} items={agents.map((a) => ({ label: a.name, icon: <AgentGlyph id={a.id} size={18} />, checked: a.id === c.agentId, disabled: !a.installed || busy, ...(a.installed ? {} : { hint: missingText(a) }), onSelect: () => chooseAgent(a.id) }))} />
          {agent?.capabilities.models && (
            <Menu header="Model" trigger={<span><Pick label="Model"><span className="truncate">{model?.name ?? c.model ?? 'Default model'}</span></Pick></span>} items={[
              { label: 'Default model', hint: `Whatever ${agent.name} is set to use`, checked: c.model === null, onSelect: () => void useApp.getState().patchConversation(c.id, { model: null, effort: null }) },
              ...agent.models.map((m) => ({ label: m.name, ...(m.description ? { hint: m.description } : {}), checked: m.id === c.model, onSelect: () => void useApp.getState().patchConversation(c.id, { model: m.id, effort: null }) })),
              ...(agent.models.length === 0 ? [{ label: 'Load the model list', hint: `Connects to ${agent.name}`, onSelect: () => void api('agents:connect', agent.id) }] : [])
            ]} />
          )}
          {agent?.capabilities.effort && efforts.length > 0 && (
            <Menu header="Reasoning effort" trigger={<span><Pick label="Reasoning effort">{c.effort ? `${c.effort} effort` : 'Default effort'}</Pick></span>} items={[{ label: 'Default', checked: c.effort === null, onSelect: () => void useApp.getState().patchConversation(c.id, { effort: null }) }, ...efforts.map((e) => ({ label: e, checked: e === c.effort, onSelect: () => void useApp.getState().patchConversation(c.id, { effort: e }) }))]} />
          )}
          <Menu header="Permissions" trigger={<span><Pick label="Permissions">{PERMISSIONS[c.permission].icon}{PERMISSIONS[c.permission].label}</Pick></span>} items={(Object.keys(PERMISSIONS) as PermissionProfile[]).map((p) => ({ label: PERMISSIONS[p].label, hint: PERMISSIONS[p].hint, icon: PERMISSIONS[p].icon, checked: p === c.permission, onSelect: () => void useApp.getState().patchConversation(c.id, { permission: p }) }))} />
          <span className="flex-1" />
          <input ref={picker} type="file" multiple hidden onChange={(e) => { void addFiles([...(e.target.files ?? [])]); e.target.value = '' }} />
          <IconButton label="Attach images or text files" side="top" onClick={() => picker.current?.click()}><ImagePlus size={15} /></IconButton>
          {busy
            ? <IconButton label="Stop (Esc)" side="top" onClick={stop} className="ml-1 size-8 rounded-lg bg-text text-bg hover:bg-text/85 hover:text-bg"><Square size={12} fill="currentColor" /></IconButton>
            : <IconButton label="Send" side="top" disabled={!text.trim()} onClick={() => void send()} className="ml-1 size-8 rounded-lg bg-primary text-on-primary hover:bg-primary hover:text-on-primary hover:brightness-110"><ArrowUp size={16} /></IconButton>}
        </div>
      </div>
    </div>
  )
}
