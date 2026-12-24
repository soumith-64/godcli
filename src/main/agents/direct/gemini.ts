import type { AgentModel } from '@shared/types'
import type { PromptInput } from '../types'
import type { ToolCall, ToolResult } from './tools'
import { newestFirst, versionOf, type Choice } from './route'
import { History, request, serverEvents, trimmed, type Ask, type Provider, type Reply, type Wire, type WireOptions } from './wire'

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

const GREETING = 'You are a coding agent in NeuroDesk AI, a desktop app, working in the user\'s project. Reply to this greeting in one or two short, friendly sentences.'

class GeminiWire extends History<Content> implements Wire {
  constructor(private readonly key: string, private readonly options: WireOptions, previous: Wire | null) {
    super()
    if (previous instanceof GeminiWire) this.history = previous.history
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
  async reply(ask: Ask, retry = true): Promise<Reply> {
    const contents = trimmed(this.history, 2_000_000, (m) => m.role === 'user' && !m.parts.some((p) => p.functionResponse))
    // A greeting needs neither the tools nor the project's instructions, and a shorter request can be answered sooner.
    const light = this.options.greeting && retry && !contents.some((m) => m.parts.some((p) => p.functionCall))
    const response = await request(`${base()}/v1beta/models/${encodeURIComponent(this.options.model)}:streamGenerateContent?alt=sse`, {
      method: 'POST', signal: ask.signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': this.key },
      body: JSON.stringify({
        ...(this.options.effort ? { generationConfig: { thinkingConfig: { thinkingLevel: this.options.effort.toUpperCase() } } } : {}),
        systemInstruction: { parts: [{ text: light ? GREETING : this.options.system }] }, contents,
        ...(light ? {} : { tools: [{ functionDeclarations: this.options.tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.schema })) }] })
      })
    }, 'Google', ask)
    const parts: Part[] = []
    const calls: ToolCall[] = []
    let finish = ''
    let note = ''
    let usage: Reply['usage'] = null
    for await (const chunk of serverEvents<Chunk>(response)) {
      ask.onProgress()
      if (chunk.error) throw new Error(chunk.error.message)
      if (chunk.promptFeedback?.blockReason) finish = chunk.promptFeedback.blockReason
      const u = chunk.usageMetadata
      if (u) usage = { inputTokens: u.promptTokenCount ?? 0, outputTokens: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0), cachedTokens: u.cachedContentTokenCount ?? 0, contextUsed: u.promptTokenCount ?? 0 }
      const candidate = chunk.candidates?.[0]
      if (candidate?.finishReason) finish = candidate.finishReason
      if (candidate?.finishMessage) note = candidate.finishMessage
      for (const part of candidate?.content?.parts ?? []) {
        parts.push(part)
        if (part.text && !part.thought) ask.onText(part.text)
        if (part.functionCall) calls.push({ id: part.functionCall.id ?? `local:${crypto.randomUUID()}`, name: part.functionCall.name, input: part.functionCall.args ?? {} })
      }
    }
    // The model sometimes garbles a tool call, or tries one when none was offered; asking again normally works.
    if ((finish === 'MALFORMED_FUNCTION_CALL' || finish === 'UNEXPECTED_TOOL_CALL') && retry) return this.reply(ask, false)
    const stop: Reply['stop'] = finish === 'MAX_TOKENS' ? 'length' : finish === 'STOP' ? (calls.length ? 'tools' : 'end') : 'refused'
    // A reply that was cut off may hold half a call, so it is not kept.
    if (parts.length && (stop === 'tools' || stop === 'end')) this.history.push({ role: 'model', parts })
    return { calls, stop, usage, note: note || (stop === 'refused' ? `Google ended the reply (${finish || 'no reason given'})` : '') }
  }
}

/** Models before version 3 count thinking in tokens instead, and Flash-Lite hardly thinks unless it is told to. */
const takesEffort = (id: string): boolean => !/lite|gemini-3-pro/.test(id) && (/latest$/.test(id) || versionOf(id) >= 3)

export function geminiProvider(key: () => string): Provider {
  const limits = new Map<string, number>()
  return {
    async models(): Promise<AgentModel[]> {
      const response = await request(`${base()}/v1beta/models?pageSize=1000`, { headers: { 'x-goog-api-key': key() }, signal: AbortSignal.timeout(30_000) }, 'Google')
      const { models = [] } = (await response.json()) as { models?: Listed[] }
      return models.filter((m) => m.supportedGenerationMethods?.includes('generateContent') && /^models\/gemini-/.test(m.name) && !/tts|image|audio|live|embedding|robotics|computer-use/.test(m.name)).map((m) => {
        const id = m.name.replace('models/', '')
        if (m.inputTokenLimit) limits.set(id, m.inputTokenLimit)
        return { id, name: m.displayName ?? id, supportsImages: true, ...(takesEffort(id) ? { efforts: ['low', 'medium', 'high'] } : {}), ...(m.description ? { description: m.description.slice(0, 160) } : {}) }
      })
    },
    pickDefault: (models) => (models.length === 0 || models.some((m) => m.id === DEFAULT_GEMINI) ? DEFAULT_GEMINI : (models.find((m) => /flash/.test(m.id)) ?? models[0]!).id),
    // Flash-Lite answers soonest. Flash is Google's quick model for coding; the larger ones are slower and cost
    // more, so they are left for the person to choose.
    route: (models, quick, brief) => {
      const ids = models.map((m) => m.id)
      const pick = (kind: RegExp): string[] => newestFirst(ids.filter((id) => kind.test(id)))
      const flash = [...pick(/^gemini-[\d.]+-flash$/), ...pick(/^gemini-flash-latest$/)].slice(0, 2)
      const lite = [...pick(/^gemini-[\d.]+-flash-lite$/), ...pick(/^gemini-flash-lite-latest$/)].slice(0, 2)
      return quick
        ? [...lite, ...flash].map((model): Choice => ({ model, effort: takesEffort(model) ? 'low' : null }))
        : [...flash, ...lite.slice(0, 1)].map((model): Choice => ({ model, effort: brief && takesEffort(model) ? 'low' : null }))
    },
    wire: (options, previous) => {
      const wire = new GeminiWire(key(), options, previous)
      const reply = wire.reply.bind(wire)
      wire.reply = async (ask) => {
        const result = await reply(ask)
        const contextWindow = limits.get(options.model)
        return result.usage && contextWindow ? { ...result, usage: { ...result.usage, contextWindow } } : result
      }
      return wire
    }
  }
}
