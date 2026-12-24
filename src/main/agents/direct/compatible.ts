import type { AgentModel } from '@shared/types'
import type { PromptInput } from '../types'
import type { ToolResult } from './tools'
import { History, request, serverEvents, trimmed, type Ask, type Provider, type Reply, type Wire, type WireOptions } from './wire'

/** A call as it streams in: the first piece names the function and later pieces extend its arguments. */
interface Call {
  index?: number
  id?: string
  type?: string
  function?: { name?: string; arguments?: string }
  [key: string]: unknown
}
interface Delta {
  content?: string | null
  tool_calls?: Call[]
  reasoning_content?: string
  reasoning_details?: unknown[]
}
interface Chunk {
  choices?: { delta?: Delta; finish_reason?: string | null }[]
  usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } | null } | null
  error?: { message: string }
}
type ChatMessage = { role: 'system' | 'user' | 'assistant' | 'tool'; [key: string]: unknown }

export interface ListedModel {
  id: string
  name?: string
  created?: number
  description?: string
  context_length?: number
  pricing?: { prompt?: string; completion?: string }
  supported_parameters?: string[]
  architecture?: { input_modalities?: string[] }
}
export interface CompatibleOptions {
  name: string
  baseUrl: string
  key: () => string | null
  usable?: (id: string) => boolean
  preferred?: (id: string) => boolean
  /** Small, quick models for short messages. */
  fast?: (id: string) => boolean
  /** For a service with many unrelated models: which to list, best first, and which of them cost nothing. */
  rank?: (models: ListedModel[]) => { model: ListedModel; free: boolean }[]
  /** How much of a conversation to send, in characters, for services that accept little at a time. */
  budget?: number
}

/** The chat interface that OpenAI introduced and most other services and local servers copy. */
class CompatibleWire extends History<ChatMessage> implements Wire {
  constructor(private readonly service: CompatibleOptions, private readonly options: WireOptions, previous: Wire | null) {
    super()
    if (previous instanceof CompatibleWire) this.history = previous.history
  }
  user(prompt: PromptInput): void {
    // Text-only servers often accept nothing but a plain string.
    const content = prompt.images.length === 0 ? prompt.text : [...prompt.images.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.mime};base64,${i.base64}` } })), { type: 'text', text: prompt.text }]
    this.history.push({ role: 'user', content })
  }
  results(results: ToolResult[]): void {
    for (const r of results) this.history.push({ role: 'tool', tool_call_id: r.id, content: r.ok ? r.text : `Error: ${r.text}` })
  }
  async reply(ask: Ask): Promise<Reply> {
    const response = await request(`${this.service.baseUrl}/chat/completions`, {
      method: 'POST', signal: ask.signal, headers: headers(this.service),
      body: JSON.stringify({
        model: this.options.model, stream: true, stream_options: { include_usage: true },
        messages: [{ role: 'system', content: this.options.system }, ...trimmed(this.history, this.service.budget ?? 400_000, (m) => m.role === 'user')],
        tools: this.options.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.schema } }))
      })
    }, this.service.name, ask)
    let content = ''
    let reasoning = ''
    const details: unknown[] = []
    const calls: Call[] = []
    let finish = ''
    let usage: Reply['usage'] = null
    for await (const chunk of serverEvents<Chunk>(response)) {
      ask.onProgress()
      if (chunk.error) throw new Error(chunk.error.message)
      if (chunk.usage) {
        const input = chunk.usage.prompt_tokens ?? 0
        usage = { inputTokens: input, outputTokens: chunk.usage.completion_tokens ?? 0, cachedTokens: chunk.usage.prompt_tokens_details?.cached_tokens ?? 0, contextUsed: input }
      }
      const choice = chunk.choices?.[0]
      if (choice?.finish_reason) finish = choice.finish_reason
      const delta = choice?.delta
      if (!delta) continue
      if (delta.content) {
        content += delta.content
        ask.onText(delta.content)
      }
      reasoning += delta.reasoning_content ?? ''
      details.push(...(delta.reasoning_details ?? []))
      for (const piece of delta.tool_calls ?? []) {
        // Some servers give every call the same index, so a new id also starts a new call.
        const open = calls.findLast((c) => c.index === piece.index)
        if (open && (!piece.id || piece.id === open.id)) {
          open.function = { name: open.function?.name || piece.function?.name || '', arguments: (open.function?.arguments ?? '') + (piece.function?.arguments ?? '') }
        } else calls.push({ ...piece, id: piece.id || crypto.randomUUID(), type: 'function' })
      }
    }
    if (!finish) throw new Error(`${this.service.name} closed the connection before the reply was finished`)
    const stop: Reply['stop'] = finish === 'length' ? 'length' : finish === 'content_filter' ? 'refused' : calls.length ? 'tools' : 'end'
    if (stop === 'tools' || stop === 'end') {
      this.history.push({
        role: 'assistant', content,
        ...(calls.length ? {
          tool_calls: calls.map(({ index: _, ...call }) => call),
          // Reasoning models need their own notes back while they are still working through tools.
          ...(reasoning ? { reasoning_content: reasoning } : {}), ...(details.length ? { reasoning_details: details } : {})
        } : {})
      })
    }
    return { calls: calls.map((c) => ({ id: c.id!, name: c.function?.name ?? '', input: c.function?.arguments ?? '' })), stop, usage, note: stop === 'refused' ? `${this.service.name} blocked the reply` : '' }
  }
}

function headers(service: CompatibleOptions): Record<string, string> {
  const key = service.key()
  return { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) }
}

export function compatibleProvider(service: CompatibleOptions): Provider {
  // With many unrelated models on offer, picking one could cost more than the person expects.
  let free: string[] = []
  const pickDefault = (models: AgentModel[]): string | null => (service.rank ? models.find((m) => free.includes(m.id)) : service.preferred ? (models.find((m) => service.preferred!(m.id)) ?? models[0]) : models.length === 1 ? models[0] : undefined)?.id ?? null
  return {
    async models(): Promise<AgentModel[]> {
      const response = await request(`${service.baseUrl}/models`, { headers: headers(service), signal: AbortSignal.timeout(30_000) }, service.name)
      const { data } = (await response.json()) as { data: ListedModel[] }
      if (service.rank) {
        const ranked = service.rank(data)
        free = ranked.filter((r) => r.free).map((r) => r.model.id)
        return ranked.map(({ model: m, free: none }) => ({ id: m.id, name: m.name ?? m.id, description: none ? 'Free' : 'Paid', supportsImages: m.architecture?.input_modalities?.includes('image') ?? false }))
      }
      return data.filter((m) => service.usable?.(m.id) ?? !/embed|whisper|tts|image|moderation|guard/i.test(m.id))
        .toSorted((a, b) => (b.created ?? 0) - (a.created ?? 0)).map((m) => ({ id: m.id, name: m.name ?? m.id, supportsImages: true }))
    },
    pickDefault,
    route: (models, quick) => {
      // Free models are often busy, so a few are tried in turn. One that costs money is never chosen for the person.
      if (service.rank) return free.filter((id) => models.some((m) => m.id === id)).slice(0, 4).map((model) => ({ model, effort: null }))
      const small = quick && service.fast ? models.find((m) => service.fast!(m.id))?.id : undefined
      return [small, pickDefault(models)].filter((id) => id != null).map((model) => ({ model, effort: null }))
    },
    wire: (options, previous) => new CompatibleWire(service, options, previous)
  }
}
