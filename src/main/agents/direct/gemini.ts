import type { AgentModel } from '@shared/types'
import type { PromptInput } from '../types'
import type { ToolCall, ToolResult } from './tools'
import { request, serverEvents, trimmed, type Provider, type Reply, type Wire, type WireOptions } from './wire'

/** Google's own reply parts. Unknown fields, such as thought signatures, are kept and sent back untouched. */
interface Part {
  text?: string
  thought?: boolean
  inlineData?: { mimeType: string; data: string }
  functionCall?: { id?: string; name: string; args?: Record<string, unknown> }
  functionResponse?: { id?: string; name: string; response: Record<string, unknown> }
  [key: string]: unknown
}
interface Content {
  role: 'user' | 'model'
  parts: Part[]
}
interface Chunk {
  candidates?: { content?: Partial<Content>; finishReason?: string; finishMessage?: string }[]
  promptFeedback?: { blockReason?: string }
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number; cachedContentTokenCount?: number }
  error?: { message: string }
}
interface Listed {
  name: string
  displayName?: string
  description?: string
  inputTokenLimit?: number
  supportedGenerationMethods?: string[]
}

export const DEFAULT_GEMINI = 'gemini-flash-latest'
const base = (): string => (process.env.GOOGLE_GEMINI_BASE_URL ?? 'https://generativelanguage.googleapis.com').replace(/\/$/, '')

class GeminiWire implements Wire {
  private history: Content[]
  constructor(private readonly key: string, private readonly options: WireOptions, previous: Wire | null) {
    this.history = previous instanceof GeminiWire ? previous.history : []
  }
  user(prompt: PromptInput): void {
    this.history.push({ role: 'user', parts: [...prompt.images.map((i) => ({ inlineData: { mimeType: i.mime, data: i.base64 } })), { text: prompt.text }] })
  }
  results(results: ToolResult[]): void {
    this.history.push({
      role: 'user',
      // Only ids that Google issued go back to it.
      parts: results.map((r) => ({ functionResponse: { name: r.name, response: { [r.ok ? 'output' : 'error']: r.text }, ...(r.id.startsWith('local:') ? {} : { id: r.id }) } }))
    })
  }
  async reply(signal: AbortSignal, onText: (text: string) => void, retry = true): Promise<Reply> {
    const contents = trimmed(this.history, 2_000_000, (m) => m.role === 'user' && !m.parts.some((p) => p.functionResponse))
    const response = await request(`${base()}/v1beta/models/${encodeURIComponent(this.options.model)}:streamGenerateContent?alt=sse`, {
      method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': this.key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: this.options.system }] }, contents,
        tools: [{ functionDeclarations: this.options.tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.schema })) }]
      })
    }, 'Google')
    const parts: Part[] = []
    const calls: ToolCall[] = []
    let finish = ''
    let note = ''
    let usage: Reply['usage'] = null
    for await (const chunk of serverEvents<Chunk>(response)) {
      if (chunk.error) throw new Error(chunk.error.message)
      if (chunk.promptFeedback?.blockReason) finish = chunk.promptFeedback.blockReason
      const u = chunk.usageMetadata
      if (u) usage = { inputTokens: u.promptTokenCount ?? 0, outputTokens: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0), cachedTokens: u.cachedContentTokenCount ?? 0, contextUsed: u.promptTokenCount ?? 0 }
      const candidate = chunk.candidates?.[0]
      if (candidate?.finishReason) finish = candidate.finishReason
      if (candidate?.finishMessage) note = candidate.finishMessage
      for (const part of candidate?.content?.parts ?? []) {
        parts.push(part)
        if (part.text && !part.thought) onText(part.text)
        if (part.functionCall) calls.push({ id: part.functionCall.id ?? `local:${crypto.randomUUID()}`, name: part.functionCall.name, input: part.functionCall.args ?? {} })
      }
    }
    // The model sometimes garbles a tool call; asking again normally works.
    if (finish === 'MALFORMED_FUNCTION_CALL' && retry) return this.reply(signal, onText, false)
    const stop: Reply['stop'] = finish === 'MAX_TOKENS' ? 'length' : finish === 'STOP' ? (calls.length ? 'tools' : 'end') : 'refused'
    // A reply that was cut off may hold half a call, so it is not kept.
    if (parts.length && (stop === 'tools' || stop === 'end')) this.history.push({ role: 'model', parts })
    return { calls, stop, usage, note: note || (stop === 'refused' ? `Google ended the reply (${finish || 'no reason given'})` : '') }
  }
}

export function geminiProvider(key: () => string): Provider {
  const limits = new Map<string, number>()
  return {
    async models(): Promise<AgentModel[]> {
      const response = await request(`${base()}/v1beta/models?pageSize=1000`, { headers: { 'x-goog-api-key': key() }, signal: AbortSignal.timeout(30_000) }, 'Google')
      const { models = [] } = (await response.json()) as { models?: Listed[] }
      return models.filter((m) => m.supportedGenerationMethods?.includes('generateContent') && /^models\/gemini-/.test(m.name) && !/tts|image|audio|live|embedding|robotics|computer-use/.test(m.name)).map((m) => {
        const id = m.name.replace('models/', '')
        if (m.inputTokenLimit) limits.set(id, m.inputTokenLimit)
        return { id, name: m.displayName ?? id, supportsImages: true, ...(m.description ? { description: m.description.slice(0, 160) } : {}) }
      })
    },
    pickDefault: (models) => (models.length === 0 || models.some((m) => m.id === DEFAULT_GEMINI) ? DEFAULT_GEMINI : (models.find((m) => /flash/.test(m.id)) ?? models[0]!).id),
    wire: (options, previous) => {
      const wire = new GeminiWire(key(), options, previous)
      const reply = wire.reply.bind(wire)
      wire.reply = async (signal, onText) => {
        const result = await reply(signal, onText)
        const contextWindow = limits.get(options.model)
        return result.usage && contextWindow ? { ...result, usage: { ...result.usage, contextWindow } } : result
      }
      return wire
    }
  }
}
