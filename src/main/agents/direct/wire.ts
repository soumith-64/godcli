import type { AgentModel, Usage } from '@shared/types'
import type { PromptInput } from '../types'
import type { Choice } from './route'
import type { ToolCall, ToolResult, ToolSpec } from './tools'

export interface Reply {
  calls: ToolCall[]
  /** `tools` is the only state in which the calls may run. */
  stop: 'tools' | 'end' | 'length' | 'refused'
  note?: string
  usage: Usage | null
}

/** One request to a model, and what to tell the person while it is under way. */
export interface Ask {
  signal: AbortSignal
  onText(text: string): void
  /** Something arrived, even if it is not text yet. */
  onProgress(): void
  /** How often to try the same model again when the service is busy. */
  retries: number
  onRetry(seconds: number): void
  /** Says why nothing is happening yet, and that it is not the model's fault. Null when the wait is over. */
  onWait(note: string | null): void
}

/** One conversation in a provider's own message format. History is only ever added to, except for `rewind`. */
export interface Wire {
  /** How much history there is. */
  readonly length: number
  /** Forgets everything after an earlier `length`, to ask another model the same thing. */
  rewind(length: number): void
  user(prompt: PromptInput): void
  results(results: ToolResult[]): void
  reply(ask: Ask): Promise<Reply>
}
export abstract class History<T> {
  protected history: T[] = []
  get length(): number {
    return this.history.length
  }
  rewind(length: number): void {
    this.history.length = length
  }
}
/** Model and effort can change between two requests of one conversation. */
export interface WireOptions {
  model: string
  effort: string | null
  system: string
  tools: ToolSpec[]
  /** The message is only a greeting, so the model should answer without looking at the project. */
  greeting: boolean
}

export interface Provider {
  /** Asks the service which models this key or server offers. Fails when the key is not accepted. */
  models(): Promise<AgentModel[]>
  pickDefault(models: AgentModel[]): string | null
  /** The models to use when the person leaves the choice to NeuroDesk, best first. */
  route?(models: AgentModel[], quick: boolean, brief: boolean): Choice[]
  wire(options: WireOptions, previous: Wire | null): Wire
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly body = '') {
    super(message)
  }
}

const wait = (ms: number, signal?: AbortSignal | null): Promise<void> => new Promise((done, fail) => {
  const timer = setTimeout(done, ms)
  signal?.addEventListener('abort', () => { clearTimeout(timer); fail(new Error('Stopped')) }, { once: true })
})

export const pause = wait

/** Pulls the readable part out of an error body. Google wraps its errors in a list. */
function errorMessage(body: string, status: number): string {
  try {
    const parsed = JSON.parse(body) as unknown
    const error = (Array.isArray(parsed) ? parsed[0] : parsed) as { error?: { message?: string } | string }
    const text = typeof error.error === 'string' ? error.error : error.error?.message
    if (text) return text.slice(0, 1000)
  } catch {
    // Not JSON; the status says enough.
  }
  return `The service answered with status ${status}`
}

/** Tries again when the service is briefly busy. A longer wait is reported as a limit instead. */
export async function request(url: string, init: RequestInit, name: string, ask?: Pick<Ask, 'retries' | 'onRetry'>): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    let response: Response
    try {
      response = await fetch(url, init)
    } catch (error) {
      if (init.signal?.aborted) throw error
      throw new Error(`Could not reach ${name}. ${((error as Error).cause as Error | undefined)?.message ?? (error as Error).message}`, { cause: error })
    }
    if (response.ok) return response
    const body = await response.text()
    const after = Number(response.headers.get('retry-after')) || Number(/"retryDelay":\s*"([\d.]+)s"/.exec(body)?.[1]) || 2 ** attempt
    if ([429, 500, 502, 503, 529].includes(response.status) && attempt < (ask?.retries ?? 2) && after <= 20) {
      ask?.onRetry(after)
      await wait(after * 1000, init.signal)
      continue
    }
    throw new ApiError(errorMessage(body, response.status), response.status, body)
  }
}

export async function* textLines(response: Response): AsyncGenerator<string> {
  const decoder = new TextDecoder()
  let rest = ''
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    const parts = (rest + decoder.decode(chunk, { stream: true })).split(/\r?\n/)
    rest = parts.pop()!
    yield* parts
  }
  if (rest) yield rest
}
export async function* serverEvents<T>(response: Response): AsyncGenerator<T> {
  for await (const line of textLines(response)) {
    if (!line.startsWith('data:')) continue
    const data = line.slice(5).trim()
    if (data && data !== '[DONE]') yield JSON.parse(data) as T
  }
}

/**
 * Keeps a conversation within a character budget by dropping whole earlier exchanges. The newest one is always
 * kept, and a cut never lands between a tool call and its result.
 */
export function trimmed<T>(history: T[], budget: number, startsTurn: (m: T) => boolean): T[] {
  const size = (m: T): number => JSON.stringify(m).length
  let total = history.reduce((sum, m) => sum + size(m), 0)
  let from = 0
  while (total > budget) {
    const next = history.findIndex((m, i) => i > from && startsTurn(m))
    if (next < 0) break
    for (; from < next; from++) total -= size(history[from]!)
  }
  return from ? history.slice(from) : history
}
