import type { AgentModel } from '@shared/types'
import type { PromptInput } from '../types'
import type { ToolCall, ToolResult } from './tools'
import { History, request, textLines, trimmed, type Ask, type Provider, type Reply, type Wire, type WireOptions } from './wire'

interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  images?: string[]
  tool_name?: string
  tool_calls?: { id?: string; function: { name: string; arguments: Record<string, unknown> } }[]
}
interface Chunk {
  message?: ChatMessage
  done?: boolean
  done_reason?: string
  prompt_eval_count?: number
  eval_count?: number
  error?: string
}

/** Ollama's own default is too short for tool use, and longer needs more memory. */
const CONTEXT = 16_384

export function ollamaBase(): string {
  const host = process.env.OLLAMA_HOST ?? ''
  if (!host) return 'http://127.0.0.1:11434'
  const url = /^https?:\/\//.test(host) ? host : `http://${host}`
  // 0.0.0.0 tells the server to listen everywhere; it is not an address to call.
  const parsed = new URL(url.replace('//0.0.0.0', '//127.0.0.1'))
  if (!parsed.port && !/^https/.test(url)) parsed.port = '11434'
  return parsed.origin
}

/** One local answer at a time: several at once would share the same memory and each become slower. */
let queue: Promise<void> = Promise.resolve()
async function turn(ask: Ask): Promise<() => void> {
  const before = queue
  let leave = (): void => {}
  queue = before.then(() => new Promise<void>((done) => (leave = done)))
  let waiting = true
  void before.then(() => (waiting = false))
  await Promise.resolve()
  const say = (): void => { if (waiting) ask.onWait('Waiting for another local answer to finish') }
  say()
  const timer = setInterval(say, 60_000)
  const stopped = new Promise<never>((_, fail) => ask.signal.addEventListener('abort', () => fail(new Error('Stopped')), { once: true }))
  try {
    await Promise.race([before, stopped])
  } catch (error) {
    // Whoever is next still waits for the answer that is under way.
    void queue.catch(() => {})
    void before.then(() => queueMicrotask(() => leave()))
    throw error
  } finally {
    clearInterval(timer)
  }
  ask.onWait(null)
  return () => leave()
}

class OllamaWire extends History<ChatMessage> implements Wire {
  constructor(private readonly options: WireOptions, private readonly context: number, previous: Wire | null) {
    super()
    if (previous instanceof OllamaWire) this.history = previous.history
  }
  user(prompt: PromptInput): void {
    this.history.push({ role: 'user', content: prompt.text, ...(prompt.images.length ? { images: prompt.images.map((i) => i.base64) } : {}) })
  }
  results(results: ToolResult[]): void {
    // One large result would push everything else out of a small context.
    for (const r of results) this.history.push({ role: 'tool', tool_name: r.name, content: (r.ok ? r.text : `Error: ${r.text}`).slice(0, 12_000) })
  }
  async reply(ask: Ask): Promise<Reply> {
    const leave = await turn(ask)
    try {
      return await this.answer(ask)
    } finally {
      leave()
    }
  }
  private async answer(ask: Ask): Promise<Reply> {
    const messages: ChatMessage[] = [{ role: 'system', content: this.options.system }, ...trimmed(this.history, this.context * 2.5, (m) => m.role === 'user')]
    const response = await request(`${ollamaBase()}/api/chat`, {
      method: 'POST', signal: ask.signal, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: this.options.model, messages, stream: true, options: { num_ctx: this.context }, tools: this.options.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.schema } })) })
    }, 'Ollama', ask)
    let content = ''
    const calls: ToolCall[] = []
    const raw: NonNullable<ChatMessage['tool_calls']> = []
    let last: Chunk | null = null
    for await (const line of textLines(response)) {
      if (!line.trim()) continue
      const chunk = JSON.parse(line) as Chunk
      ask.onProgress()
      if (chunk.error) throw new Error(chunk.error)
      if (chunk.message?.content) {
        content += chunk.message.content
        ask.onText(chunk.message.content)
      }
      for (const call of chunk.message?.tool_calls ?? []) {
        raw.push(call)
        calls.push({ id: crypto.randomUUID(), name: call.function.name, input: call.function.arguments })
      }
      if (chunk.done) last = chunk
    }
    if (!last) throw new Error('Ollama closed the connection before the reply was finished')
    this.history.push({ role: 'assistant', content, ...(raw.length ? { tool_calls: raw } : {}) })
    const input = last.prompt_eval_count ?? 0
    return {
      calls, stop: calls.length ? 'tools' : last.done_reason === 'length' ? 'length' : 'end',
      usage: { inputTokens: input, outputTokens: last.eval_count ?? 0, contextUsed: input, contextWindow: this.context }
    }
  }
}

export function ollamaProvider(): Provider {
  const windows = new Map<string, number>()
  return {
    async models(): Promise<AgentModel[]> {
      const signal = AbortSignal.timeout(20_000)
      const { models } = (await (await request(`${ollamaBase()}/api/tags`, { signal }, 'Ollama')).json()) as { models: { name: string; details?: { parameter_size?: string } }[] }
      const found = await Promise.all(models.map(async (m) => {
        const show = await request(`${ollamaBase()}/api/show`, { method: 'POST', signal, body: JSON.stringify({ model: m.name }) }, 'Ollama')
          .then((r) => r.json() as Promise<{ capabilities?: string[]; model_info?: Record<string, unknown> }>).catch(() => null)
        const own = Object.entries(show?.model_info ?? {}).find(([k]) => k.endsWith('.context_length'))?.[1]
        windows.set(m.name, Math.min(typeof own === 'number' ? own : CONTEXT, CONTEXT))
        // Without tools a model can only talk, so it cannot do an agent's work.
        if (show?.capabilities && !show.capabilities.includes('tools')) return null
        return { id: m.name, name: m.name, supportsImages: show?.capabilities?.includes('vision') ?? false, ...(m.details?.parameter_size ? { description: `${m.details.parameter_size} parameters` } : {}) }
      }))
      return found.filter((m) => m !== null)
    },
    pickDefault: (models) => models[0]?.id ?? null,
    wire: (options, previous) => new OllamaWire(options, windows.get(options.model) ?? CONTEXT, previous)
  }
}
