import { ArrowUp, ChevronDown, Columns3, CopyPlus, FileText, Lock, LockOpen, MonitorUp, Paperclip, ScanText, ShieldQuestion, Snowflake, Sparkles, Square, Users, X, SquareTerminal } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type ReactNode, type ComponentProps } from 'react'
import type { Conversation, PendingAttachment, PermissionProfile } from '@shared/types'
import { api, errorText } from '@/lib/api'
import { useReducedMotion } from '@/lib/theme'
import { bytes, cn, fuzzy } from '@/lib/utils'
import { useApp } from '@/state/app'
import { useChat, useChats } from '@/state/chat'
import { AgentGlyph } from './marks'
import { Screenshot } from './Screenshot'
import { Voice } from './Voice'
import { IconButton, Menu, Tip } from './ui'

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
const MAX_IMAGE = 5_000_000
const MAX_FILE = 50_000_000

const TEMPLATES: [string, string][] = [
  ['explain', 'Explain how this project is organised and where to start reading.'], ['review', 'Review the uncommitted changes in this project. List problems by severity. Do not edit anything.'],
  ['test', 'Run the test suite, then fix any failures at their cause.'], ['fix', 'Find and fix this problem:\n\n'], ['plan', 'Write a short plan for the following, and wait for my go-ahead before editing:\n\n'], ['docs', 'Update the documentation so it matches the current code.']
]
export const PERMISSIONS: Record<PermissionProfile, { label: string; hint: string; icon: ReactNode }> = {
  'read-only': { label: 'Read only', hint: 'Can look, cannot change anything', icon: <Lock size={13} /> },
  manual: { label: 'Ask first', hint: 'Asks before edits and commands', icon: <ShieldQuestion size={13} /> },
  automatic: { label: 'Automatic', hint: 'Edits and runs routine commands; asks when risky', icon: <LockOpen size={13} /> },
  full: { label: 'Allow commands', hint: 'Edits and runs commands without asking, except ones it knows are risky', icon: <SquareTerminal size={13} /> }
}

const EFFECTS = {
  snow: { label: 'Snow. Click for particles', next: 'particles' }, particles: { label: 'Particles. Click to turn off', next: 'off' }, off: { label: 'Let it snow', next: 'snow' }
} as const

const Pick = ({ children, label, ...trigger }: ComponentProps<'button'> & { label: string }) => <button type="button" {...trigger} className="flex h-7 max-w-44 items-center gap-1.5 rounded-md px-2 text-xs whitespace-nowrap text-text-2 hover:bg-text/8 hover:text-text"><span className="sr-only">{label}: </span>{children}<ChevronDown size={12} className="shrink-0 text-text-3" /></button>

const toBase64 = (file: File): Promise<string> => new Promise((done, fail) => {
  const reader = new FileReader()
  reader.onload = () => done((reader.result as string).split(',')[1]!)
  reader.onerror = () => fail(reader.error)
  reader.readAsDataURL(file)
})

const encodeText = (text: string): string => {
  let binary = ''
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte)
  return btoa(binary)
}

type Pending = PendingAttachment & { size: number }
/** What is written but not sent, so that changing tabs or splitting the view never loses it. */
const unsent = new Map<string, { text: string; files: Pending[] }>()

type Suggestion = { insert: string; label: string; hint?: string }

export function Composer({ conversation: c }: { conversation: Conversation }) {
  const [text, setText] = useState(() => unsent.get(c.id)?.text ?? c.draft)
  const [images, setImages] = useState<Pending[]>(() => unsent.get(c.id)?.files ?? [])
  const [picturing, setPicturing] = useState(false)
  const [reading, setReading] = useState(0)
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
  const roles = useApp((s) => s.settings.roles)
  const effect = useApp((s) => s.settings.chatEffect)
  const effects = useApp((s) => s.settings.environmentEffects && !s.settings.batterySaver && !s.settings.highContrast)
  const reduced = useReducedMotion()
  const role = roles.find((r) => r.id === c.role)
  const permission = role?.readOnly ? 'read-only' : c.permission
  const agent = agents.find((a) => a.id === c.agentId)
  const model = agent?.models.find((m) => m.id === c.model)
  const efforts = (model ?? agent?.models[0])?.efforts ?? []
  const busy = chat.runningSince !== null
  const automatic = agent?.capabilities.autoModel === true

  // Grow with the text.
  useEffect(() => {
    const el = area.current!
    el.style.height = '0'
    el.style.height = `${Math.min(el.scrollHeight, 260)}px`
  }, [text])
  useEffect(() => { unsent.set(c.id, { text, files: images }) }, [c.id, text, images])
  // Another part of the window can put a request here for the person to check and send.
  useEffect(() => {
    const fill = (e: Event): void => {
      const { id, text: next } = (e as CustomEvent<{ id: string; text: string }>).detail
      // What the person has begun to write is kept.
      if (id === c.id) setText((t) => (t.trim() ? `${t.trimEnd()}\n\n${next}` : next))
    }
    window.addEventListener('linkit:draft', fill)
    return () => window.removeEventListener('linkit:draft', fill)
  }, [c.id])
  // Keep the draft across restarts.
  useEffect(() => {
    if (text === c.draft) return
    const timer = setTimeout(() => void useApp.getState().patchConversation(c.id, { draft: text }), 500)
    return () => clearTimeout(timer)
  }, [text, c.id, c.draft])
  useEffect(() => () => {
    // The pause before saving may not have passed yet when this view closes.
    const left = unsent.get(c.id)
    const saved = useApp.getState().conversations.find((x) => x.id === c.id)
    if (left && saved && left.text !== saved.draft) void useApp.getState().patchConversation(c.id, { draft: left.text })
  }, [c.id])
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

  const attach = (item: Pending): void => {
    setImages((now) => {
      if (now.length < 10) return [...now, item]
      useApp.getState().notify('warn', `A message can hold ten attachments, so ${item.name} was left out.`)
      return now
    })
  }
  const addImage = (name: string, mime: string, data: string, size: number): void => {
    const { notify } = useApp.getState()
    if (!(model?.supportsImages ?? agent?.capabilities.images)) notify('warn', `${model?.name ?? agent?.name} does not accept images, so ${name} was not attached.`)
    else if (size > MAX_IMAGE) notify('warn', `${name} is ${bytes(size)}. Images can be up to ${bytes(MAX_IMAGE)}.`)
    else attach({ name, mime, data, size })
  }
  const addFiles = async (list: File[]): Promise<void> => {
    const { notify } = useApp.getState()
    for (const file of list) {
      const name = file.name || 'Pasted image.png'
      if (IMAGE_TYPES.includes(file.type)) {
        addImage(name, file.type, await toBase64(file), file.size)
        continue
      }
      if (file.size > MAX_FILE) {
        notify('warn', `${name} is larger than ${bytes(MAX_FILE)}, so it was not attached.`)
        continue
      }
      setReading((n) => n + 1)
      try {
        const found = await api('documents:read', name, new Uint8Array(await file.arrayBuffer()))
        if (found.kind === 'image') addImage(name.replace(/\.\w+$/, '.jpg'), found.mime, found.data, Math.round(found.data.length * 0.75))
        else {
          const data = encodeText(found.text)
          attach({ name, mime: 'text/plain', data, size: Math.round(data.length * 0.75) })
          if (found.note) notify('info', `${name}: ${found.note}.`)
        }
      } catch (error) {
        notify('warn', `${name} was not attached. ${errorText(error)}`)
      }
      setReading((n) => n - 1)
    }
  }
  const insert = (words: string): void => {
    setText((t) => `${t}${t && !/\s$/.test(t) ? ' ' : ''}${words}`)
    area.current?.focus()
  }
  const copyText = async (data: string): Promise<void> => {
    setReading((n) => n + 1)
    try {
      const found = await api('images:text', data)
      if (found) insert(found)
      else useApp.getState().notify('info', 'No text was found in that image.')
    } catch (error) {
      useApp.getState().notify('error', errorText(error))
    }
    setReading((n) => n - 1)
  }
  const isolate = async (): Promise<void> => {
    try {
      const next = await api('conversations:isolate', c.id)
      useApp.setState((s) => ({ conversations: s.conversations.map((x) => (x.id === c.id ? next : x)) }))
    } catch (error) {
      useApp.getState().notify('error', errorText(error))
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
    if (!prompt || busy || reading > 0) return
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
        {(images.length > 0 || reading > 0) && (
          <div className="flex flex-wrap gap-2 px-3 pt-3">
            {images.map((img, i) => img.mime === 'text/plain' ? (
              <span key={i} className="flex h-9 max-w-64 items-center gap-1.5 rounded-md border border-line pl-2.5 text-text-2"><FileText size={14} className="shrink-0" /><span className="truncate">{img.name}</span><span className="shrink-0 text-xs text-text-3">{bytes(img.size)}</span><button type="button" aria-label={`Remove ${img.name}`} onClick={() => setImages(images.toSpliced(i, 1))} className="grid size-8 shrink-0 place-items-center hover:text-text"><X size={12} /></button></span>
            ) : (
              <figure key={i} className="group relative overflow-hidden rounded-md border border-line">
                <img src={`data:${img.mime};base64,${img.data}`} alt={img.name} className="h-16 w-20 object-cover" />
                <figcaption className="absolute inset-x-0 bottom-0 truncate bg-black/65 px-1 text-[10px] text-white">{bytes(img.size)}</figcaption>
                <button type="button" aria-label={`Remove ${img.name}`} onClick={() => setImages(images.toSpliced(i, 1))} className="absolute top-0.5 right-0.5 grid size-5 place-items-center rounded bg-black/65 text-white"><X size={12} /></button>
                <Tip label="Copy the text in this image"><button type="button" aria-label={`Copy the text in ${img.name}`} onClick={() => void copyText(img.data)} className="absolute top-0.5 left-0.5 grid size-5 place-items-center rounded bg-black/65 text-white"><ScanText size={12} /></button></Tip>
              </figure>
            ))}
            {reading > 0 && <span role="status" className="flex h-9 items-center text-text-3">Reading…</span>}
          </div>
        )}
        <textarea
          ref={area} value={text} rows={1} aria-label="Message" placeholder={busy ? `${agent?.name} is working. You can write the next message now.` : 'What should we work on? @ for files, / for templates'}
          onChange={(e) => { setText(e.target.value); setCaret(e.target.selectionStart); setDismissed(false); setHistoryAt(-1) }} onSelect={(e) => setCaret(e.currentTarget.selectionStart)} onKeyDown={keyDown} onPaste={paste}
          className="block placeholder-shown:overflow-hidden placeholder-shown:text-ellipsis placeholder-shown:whitespace-nowrap max-h-[260px] min-h-11 w-full resize-none bg-transparent px-4 pt-3 pb-1 text-base"
        />
        <div className="flex flex-wrap items-center gap-0.5 px-2 pb-2">
          <Menu header={started ? 'Hand over to' : 'Agent'} trigger={<Pick label="Agent"><AgentGlyph id={c.agentId} size={15} /><span className="truncate">{agent?.name ?? c.agentId}</span></Pick>} items={agents.map((a) => ({ label: a.name, icon: <AgentGlyph id={a.id} size={18} />, checked: a.id === c.agentId, disabled: busy, ...(a.installed ? {} : { hint: a.setup === 'key' ? 'Add a key' : 'Set up' }), onSelect: () => (a.installed ? chooseAgent(a.id) : useApp.getState().openPage('agents')) }))} />
          {agent?.capabilities.models && (
            <Menu header="Model" trigger={<Pick label="Model"><span className="truncate">{model?.name ?? c.model ?? (automatic ? 'Automatic' : 'Default model')}</span></Pick>} items={[
              { label: automatic ? 'Automatic' : 'Default model', hint: automatic ? 'The fastest model for short messages, a stronger one for work' : `Whatever ${agent.name} is set to use`, checked: c.model === null, onSelect: () => void useApp.getState().patchConversation(c.id, { model: null, effort: null }) },
              ...agent.models.map((m) => ({ label: m.name, ...(m.description ? { hint: m.description } : {}), checked: m.id === c.model, onSelect: () => void useApp.getState().patchConversation(c.id, { model: m.id, effort: null }) })),
              ...(agent.models.length === 0 ? [{ label: 'Load the model list', hint: `Connects to ${agent.name}`, onSelect: () => void api('agents:connect', agent.id) }] : [])
            ]} />
          )}
          {agent?.capabilities.effort && efforts.length > 0 && !(automatic && c.model === null) && (
            <Menu header="Reasoning effort" trigger={<Pick label="Reasoning effort">{c.effort ? `${c.effort} effort` : 'Default effort'}</Pick>} items={[{ label: 'Default', checked: c.effort === null, onSelect: () => void useApp.getState().patchConversation(c.id, { effort: null }) }, ...efforts.map((e) => ({ label: e, checked: e === c.effort, onSelect: () => void useApp.getState().patchConversation(c.id, { effort: e }) }))]} />
          )}
          <Menu header="Permissions" trigger={<Pick label="Permissions">{PERMISSIONS[permission].icon}{PERMISSIONS[permission].label}</Pick>} items={(Object.keys(PERMISSIONS) as PermissionProfile[]).map((p) => ({ label: PERMISSIONS[p].label, hint: PERMISSIONS[p].hint, icon: PERMISSIONS[p].icon, checked: p === permission, disabled: role?.readOnly === true && p !== 'read-only', onSelect: () => void useApp.getState().patchConversation(c.id, { permission: p }) }))} />
          <Menu header="Role" trigger={<Pick label="Role and workspace"><Users size={13} />{role?.name ?? 'No role'}</Pick>} items={[
            { label: 'No role', checked: !role, onSelect: () => void useApp.getState().patchConversation(c.id, { role: null }) },
            ...roles.map((r) => ({ label: r.name, hint: r.instructions, checked: r.id === c.role, onSelect: () => void useApp.getState().patchConversation(c.id, { role: r.id }) })),
            'separator',
            { label: 'Work in a separate copy', hint: c.workspace ? 'On. Apply its changes from the bar above.' : 'Your project stays as it is until you apply the changes', icon: <CopyPlus size={14} />, checked: c.workspace !== null, disabled: busy || c.workspace !== null, onSelect: () => void isolate() },
            { label: 'Compare several agents…', icon: <Columns3 size={14} />, onSelect: () => useApp.getState().openPage('compare') }
          ]} />
          <span className="ml-auto flex items-center gap-0.5">
          <Voice onText={insert} />
          {effects && !reduced && <IconButton label={EFFECTS[effect].label} side="top" active={effect !== 'off'} onClick={() => void useApp.getState().setSettings({ chatEffect: EFFECTS[effect].next })}>{effect === 'particles' ? <Sparkles size={15} /> : <Snowflake size={15} />}</IconButton>}
          <input ref={picker} type="file" multiple hidden onChange={(e) => { void addFiles([...(e.target.files ?? [])]); e.target.value = '' }} />
          <IconButton label="Attach a screenshot" side="top" onClick={() => setPicturing(true)}><MonitorUp size={15} /></IconButton>
          <IconButton label="Attach images or documents" side="top" onClick={() => picker.current?.click()}><Paperclip size={15} /></IconButton>
          {busy
            ? <IconButton label="Stop (Esc)" side="top" onClick={stop} className="ml-1 size-8 rounded-lg bg-text text-bg hover:bg-text/85 hover:text-bg"><Square size={12} fill="currentColor" /></IconButton>
            : <IconButton label="Send" side="top" disabled={!text.trim()} onClick={() => void send()} className="ml-1 size-8 rounded-lg bg-primary text-on-primary hover:bg-primary hover:text-on-primary hover:brightness-110"><ArrowUp size={16} /></IconButton>}
          </span>
        </div>
      </div>
      {picturing && <Screenshot onClose={() => setPicturing(false)} onDone={(file) => { setPicturing(false); void addFiles([file]) }} />}
    </div>
  )
}
