import type { AgentModel } from '@shared/types'
import type { PromptInput } from '../types'
import type { ToolCall, ToolResult } from './tools'
import { History, request, serverEvents, trimmed, type Ask, type Provider, type Reply, type Wire, type WireOptions } from './wire'

type Item = { type?: string; role?: string; [key: string]: unknown }
interface StreamEvent {
  type: string
  delta?: string
  item?: Item
  message?: string
  response?: {
    error?: { message: string } | null
    incomplete_details?: { reason?: string } | null
    usage?: { input_tokens: number; output_tokens: number; input_tokens_details?: { cached_tokens?: number } }
  }
}
const base = (): string => (process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/$/, '')

/** OpenAI's Responses interface, with nothing stored on their side: the whole conversation is sent each time. */
class OpenAiWire extends History<Item> implements Wire {
  constructor(private readonly key: string, private readonly options: WireOptions, previous: Wire | null) {
    super()
    if (previous instanceof OpenAiWire) this.history = previous.history
  }
  user(prompt: PromptInput): void {
    this.history.push({ type: 'message', role: 'user', content: [...prompt.images.map((i) => ({ type: 'input_image', image_url: `data:${i.mime};base64,${i.base64}` })), { type: 'input_text', text: prompt.text }] })
  }
  results(results: ToolResult[]): void {
    for (const r of results) this.history.push({ type: 'function_call_output', call_id: r.id, output: r.ok ? r.text : `Error: ${r.text}` })
  }
  async reply(ask: Ask): Promise<Reply> {
    const response = await request(`${base()}/responses`, {
      method: 'POST', signal: ask.signal, headers: { 'content-type': 'application/json', authorization: `Bearer ${this.key}` },
      body: JSON.stringify({
        model: this.options.model, instructions: this.options.system, input: trimmed(this.history, 1_000_000, (m) => m.role === 'user'), stream: true, store: false,
        // Reasoning comes back encrypted, only so that it can be returned with the next request.
        ...(/^(o\d|gpt-[5-9])/.test(this.options.model) ? { include: ['reasoning.encrypted_content'], ...(this.options.effort ? { reasoning: { effort: this.options.effort } } : {}) } : {}),
        tools: this.options.tools.map((t) => ({ type: 'function', name: t.name, description: t.description, parameters: t.schema, strict: false }))
      })
    }, 'OpenAI', ask)
    const items: Item[] = []
    let stop: Reply['stop'] | null = null
    let note = ''
    let usage: Reply['usage'] = null
    for await (const event of serverEvents<StreamEvent>(response)) {
      ask.onProgress()
      if ((event.type === 'response.output_text.delta' || event.type === 'response.refusal.delta') && event.delta) ask.onText(event.delta)
      else if (event.type === 'response.output_item.done' && event.item) items.push(event.item)
      else if (event.type === 'response.failed' || event.type === 'error') throw new Error(event.response?.error?.message ?? event.message ?? 'OpenAI could not finish the reply')
      else if (event.type === 'response.completed' || event.type === 'response.incomplete') {
        const u = event.response?.usage
        if (u) usage = { inputTokens: u.input_tokens, outputTokens: u.output_tokens, cachedTokens: u.input_tokens_details?.cached_tokens ?? 0, contextUsed: u.input_tokens }
        if (event.type === 'response.completed') stop = 'end'
        else {
          note = event.response?.incomplete_details?.reason ?? ''
          stop = note === 'max_output_tokens' ? 'length' : 'refused'
        }
      }
    }
    if (!stop) throw new Error('The connection to OpenAI closed before the reply was finished')
    const calls: ToolCall[] = items.filter((i) => i.type === 'function_call').map((i) => ({ id: i.call_id as string, name: i.name as string, input: i.arguments }))
    if (stop === 'end') {
      // Item ids point at stored replies, and nothing is stored.
      this.history.push(...items.map(({ id: _, ...item }) => item as Item))
      if (calls.length) stop = 'tools'
    }
    return { calls, stop, usage, note }
  }
}

export function openaiProvider(key: () => string): Provider {
  return {
    async models(): Promise<AgentModel[]> {
      const response = await request(`${base()}/models`, { headers: { authorization: `Bearer ${key()}` }, signal: AbortSignal.timeout(30_000) }, 'OpenAI')
      const { data } = (await response.json()) as { data: { id: string; created: number }[] }
      return data.filter((m) => /^(gpt-|o\d)/.test(m.id) && !/audio|realtime|image|tts|transcribe|search|instruct|live|gpt-3|\d{4}-\d{2}-\d{2}|-\d{4}(-preview)?$/.test(m.id))
        .toSorted((a, b) => b.created - a.created).map((m) => ({ id: m.id, name: m.id, supportsImages: true }))
    },
    pickDefault: (models) => (models.find((m) => /^gpt-[\d.]+$/.test(m.id)) ?? models[0])?.id ?? null,
    route: (models, quick) => {
      const full = (models.find((m) => /^gpt-[\d.]+$/.test(m.id)) ?? models[0])?.id
      const small = models.find((m) => /^gpt-[\d.]+-(mini|nano)$/.test(m.id))?.id
      if (!full) return []
      return quick ? [...(small ? [{ model: small, effort: 'low' }] : []), { model: full, effort: 'low' }] : [{ model: full, effort: null }]
    },
    wire: (options, previous) => new OpenAiWire(key(), options, previous)
  }
}
