import { create } from 'zustand'
import type { ActivityEvent, FileChange, Message, PendingAttachment, PlanStep, Usage } from '@shared/types'
import { api, errorText, on } from '@/lib/api'
import { useApp } from './app'
import { follow } from './live'
import { previewAfter } from './preview'

export interface Chat {
  loaded: boolean
  messages: Message[]
  hasEarlier: boolean
  events: ActivityEvent[]
  changes: FileChange[]
  plan: PlanStep[]
  usage: Usage | null
  waiting: string | null
  runningSince: number | null
}
const EMPTY: Chat = { loaded: false, messages: [], hasEarlier: false, events: [], changes: [], plan: [], usage: null, waiting: null, runningSince: null }
const PAGE = 100

interface ChatState {
  chats: Record<string, Chat>
  load(id: string): Promise<void>
  loadEarlier(id: string): Promise<void>
  send(id: string, text: string, attachments: PendingAttachment[]): Promise<boolean>
}

const upsert = <T extends { id: string }>(list: T[], item: T): T[] => {
  const at = list.findLastIndex((x) => x.id === item.id)
  return at < 0 ? [...list, item] : list.with(at, item)
}

export const useChats = create<ChatState>()((_set, get) => ({
  chats: {},
  async load(id) {
    if (get().chats[id]?.loaded) return
    try {
      const [messages, events, changes, running] = await Promise.all([
        api('conversations:messages', id, null), api('conversations:activity', id), api('conversations:changes', id), api('agent:running')
      ])
      update(id, { loaded: true, messages, events, changes, hasEarlier: messages.length === PAGE, ...(running.includes(id) ? { runningSince: get().chats[id]?.runningSince ?? Date.now() } : {}) })
    } catch (error) {
      useApp.getState().notify('error', errorText(error))
    }
  },
  async loadEarlier(id) {
    const chat = get().chats[id]
    const first = chat?.messages[0]
    if (!chat || !first) return
    const older = await api('conversations:messages', id, first.createdAt)
    update(id, { messages: [...older, ...get().chats[id]!.messages], hasEarlier: older.length === PAGE })
  },
  async send(id, text, attachments) {
    try {
      await api('agent:send', id, text, attachments)
      return true
    } catch (error) {
      useApp.getState().notify('error', errorText(error))
      return false
    }
  }
}))

function update(id: string, patch: Partial<Chat> | ((chat: Chat) => Partial<Chat>)): void {
  useChats.setState((s) => {
    const chat = s.chats[id] ?? EMPTY
    return { chats: { ...s.chats, [id]: { ...chat, ...(typeof patch === 'function' ? patch(chat) : patch) } } }
  })
}

// Text arrives many times a second; apply it once per frame.
const deltas = new Map<string, { conversationId: string; text: string }>()
let frame = 0
function flush(): void {
  frame = 0
  for (const [messageId, { conversationId, text }] of deltas) {
    update(conversationId, (c) => ({ waiting: null, messages: c.messages.map((m) => (m.id === messageId ? { ...m, content: m.content + text } : m)) }))
  }
  deltas.clear()
}

export function subscribeToChats(): void {
  on('message:upsert', (m) => {
    // The stored message already includes any text still waiting for a frame.
    deltas.delete(m.id)
    update(m.conversationId, (c) => ({ messages: upsert(c.messages, m) }))
  })
  on('message:delta', ({ conversationId, messageId, text }) => {
    const pending = deltas.get(messageId)
    deltas.set(messageId, { conversationId, text: (pending?.text ?? '') + text })
    // A hidden window gets no animation frames, so fall back to a timer there.
    frame ||= document.hidden ? window.setTimeout(flush, 250) : requestAnimationFrame(flush)
  })
  on('activity:upsert', (e) => {
    if (!e.conversationId) return
    const known = useChats.getState().chats[e.conversationId]?.events.some((x) => x.id === e.id)
    update(e.conversationId, (c) => ({ events: upsert(c.events, e) }))
    if (!known) follow(e)
  })
  on('turn:state', ({ conversationId, startedAt }) => {
    update(conversationId, { runningSince: startedAt, waiting: null, ...(startedAt ? { plan: [] } : {}) })
    if (!startedAt) previewAfter(conversationId, useChats.getState().chats[conversationId]?.events ?? [])
  })
  on('turn:plan', ({ conversationId, steps }) => update(conversationId, { plan: steps }))
  on('turn:waiting', ({ conversationId, text }) => update(conversationId, { waiting: text }))
  on('turn:usage', ({ conversationId, usage }) => update(conversationId, { usage }))
  on('turn:changes', ({ conversationId, changes }) => update(conversationId, { changes }))
}
export const useChat = (id: string | null): Chat => useChats((s) => (id ? s.chats[id] : undefined) ?? EMPTY)
