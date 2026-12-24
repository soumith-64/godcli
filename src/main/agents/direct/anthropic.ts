import Anthropic from '@anthropic-ai/sdk'
import type { AgentModel } from '@shared/types'
import type { PromptInput } from '../types'
import type { ToolCall, ToolResult } from './tools'
import { newestFirst } from './route'
import { History, type Ask, type Provider, type Reply, type Wire, type WireOptions } from './wire'

type Message = Anthropic.Beta.BetaMessageParam
const DEFAULT_CLAUDE = 'claude-opus-5-6'
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const

class ClaudeWire extends History<Message> implements Wire {
  constructor(private readonly client: Anthropic, private readonly options: WireOptions, private readonly info: () => Promise<Anthropic.ModelInfo>, previous: Wire | null) {
    super()
    if (previous instanceof ClaudeWire) this.history = previous.history
  }
  user(prompt: PromptInput): void {
    this.history.push({
      role: 'user',
      content: [
        ...prompt.images.map((i) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: i.mime as 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp', data: i.base64 } })),
        { type: 'text', text: prompt.text }
      ]
    })
  }
  results(results: ToolResult[]): void {
    this.history.push({ role: 'user', content: results.map((r) => ({ type: 'tool_result', tool_use_id: r.id, content: r.text, is_error: !r.ok })) })
  }
  async reply(ask: Ask): Promise<Reply> {
    const info = await this.info()
    // Adaptive thinking and server-side summaries of long conversations arrived with the same generation of models.
    const modern = info.capabilities?.thinking.types.adaptive.supported ?? false
    const fallback = /(opus|sonnet|fable)-5-[1-9]|opus-5$/.test(this.options.model)
    const stream = this.client.beta.messages.stream({
      model: this.options.model, max_tokens: Math.min(info.max_tokens ?? 16_000, 64_000), system: this.options.system, messages: this.history,
      cache_control: { type: 'ephemeral' },
      tools: this.options.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema, eager_input_streaming: true })),
      betas: [...(modern ? ['compact-2026-01-12' as const] : []), ...(fallback ? ['server-side-fallback-2026-07-01' as const] : [])],
      ...(modern ? { thinking: { type: 'adaptive' }, context_management: { edits: [{ type: 'compact_20260112' }] } } : {}),
      ...(fallback ? { fallbacks: 'default' } : {}),
      ...(this.options.effort ? { output_config: { effort: this.options.effort as (typeof EFFORTS)[number] } } : {})
    }, { signal: ask.signal, maxRetries: ask.retries })
    stream.on('streamEvent', () => ask.onProgress())
    stream.on('text', ask.onText)
    const message = await stream.finalMessage()
    const u = message.usage
    const input = u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0)
    const usage = { inputTokens: input, outputTokens: u.output_tokens, cachedTokens: u.cache_read_input_tokens ?? 0, contextUsed: input, ...(info.max_input_tokens ? { contextWindow: info.max_input_tokens } : {}) }
    const calls: ToolCall[] = message.content.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, input: b.input }))
    const stop: Reply['stop'] = message.stop_reason === 'tool_use' ? 'tools' : message.stop_reason === 'end_turn' || message.stop_reason === 'stop_sequence' ? 'end' : message.stop_reason === 'max_tokens' ? 'length' : 'refused'
    // Kept whole, including thinking and summaries, because the service checks that they come back unchanged.
    if (stop === 'tools' || stop === 'end') this.history.push({ role: 'assistant', content: message.content as Anthropic.Beta.BetaContentBlockParam[] })
    return { calls, stop, usage, note: (message.stop_details?.type === 'refusal' ? message.stop_details.explanation : null) ?? (stop === 'refused' ? `Claude ended the reply (${message.stop_reason})` : '') }
  }
}

export function anthropicProvider(key: () => string): Provider {
  const known = new Map<string, Anthropic.ModelInfo>()
  const client = (): Anthropic => new Anthropic({ apiKey: key(), authToken: null })
  return {
    async models(): Promise<AgentModel[]> {
      const models: AgentModel[] = []
      for await (const m of client().models.list({ limit: 100 })) {
        if (m.lifecycle === 'retired') continue
        known.set(m.id, m)
        const effort = m.capabilities?.effort
        models.push({
          id: m.id, name: m.display_name, supportsImages: m.capabilities?.image_input.supported ?? true,
          ...(effort?.supported ? { efforts: EFFORTS.filter((e) => effort[e]?.supported) } : {})
        })
      }
      return models
    },
    pickDefault: (models) => (models.length === 0 || models.some((m) => m.id === DEFAULT_CLAUDE) ? DEFAULT_CLAUDE : models[0]!.id),
    route: (models, quick) => {
      const haiku = newestFirst(models.map((m) => m.id).filter((id) => id.startsWith('claude-haiku-')))[0]
      const full = { model: models.length === 0 || models.some((m) => m.id === DEFAULT_CLAUDE) ? DEFAULT_CLAUDE : models[0]!.id, effort: null }
      const effort = (id: string): string | null => (models.find((m) => m.id === id)?.efforts?.includes('low') ? 'low' : null)
      return quick ? [...(haiku ? [{ model: haiku, effort: effort(haiku) }] : []), { model: full.model, effort: effort(full.model) }] : [full]
    },
    wire: (options, previous) => {
      const c = client()
      return new ClaudeWire(c, options, async () => {
        const info = known.get(options.model) ?? (await c.models.retrieve(options.model))
        known.set(options.model, info)
        return info
      }, previous)
    }
  }
}
