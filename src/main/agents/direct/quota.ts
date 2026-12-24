import type { FreeLimit, FreeUse } from '@shared/types'

/** Kept across restarts, because Google counts by the day. */
export interface CountStore {
  requests(agentId: string, day: string): { model: string; requests: number }[]
  setRequests(agentId: string, day: string, model: string, requests: number): void
}
const MINUTE = 60_000
const WARN_AT = [90, 85, 50]
const ZONE = 'America/Los_Angeles'
/** Google's day begins at midnight Pacific time. */
export const pacificDay = (now: number): string => new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, dateStyle: 'short' }).format(now)
/** When the counts start again. Looks for the next change of day, so summer time needs no special care. */
export function nextDay(now: number): number {
  const today = pacificDay(now)
  let at = Math.ceil(now / (15 * MINUTE)) * 15 * MINUTE
  while (pacificDay(at) === today) at += 15 * MINUTE
  return at
}

/**
 * Counts the requests sent on a free Google key, because Google offers no way to ask. It is an estimate: the
 * same project may be used elsewhere, and limits differ between projects. An answer from Google overrules it.
 */
export class FreeQuota {
  private readonly recent = new Map<string, number[]>()
  constructor(
    private readonly agentId: string,
    private readonly store: CountStore,
    private readonly settings: () => FreeLimit,
    private readonly warn: (text: string) => void,
    private readonly now: () => number = Date.now
  ) {}

  private limits(model: string): { day: number; minute: number } | null {
    const { on, flash, lite } = this.settings()
    if (!on) return null
    if (/flash-lite/.test(model)) return { day: lite, minute: 15 }
    return /flash/.test(model) ? { day: flash, minute: 5 } : null
  }
  private used(model: string): number {
    return this.store.requests(this.agentId, pacificDay(this.now())).find((r) => r.model === model)?.requests ?? 0
  }
  spent(model: string): boolean {
    const limit = this.limits(model)
    return limit !== null && this.used(model) >= limit.day
  }
  /** Milliseconds until another request fits into Google's limit for one minute. */
  wait(model: string): number {
    const limit = this.limits(model)
    if (!limit) return 0
    const times = (this.recent.get(model) ?? []).filter((t) => t > this.now() - MINUTE)
    this.recent.set(model, times)
    return times.length < limit.minute ? 0 : times[times.length - limit.minute]! + MINUTE - this.now()
  }
  count(model: string, name: string): void {
    const limit = this.limits(model)
    const before = this.used(model)
    this.recent.set(model, [...(this.recent.get(model) ?? []), this.now()])
    this.store.setRequests(this.agentId, pacificDay(this.now()), model, before + 1)
    if (!limit) return
    const share = (n: number): number => (n / limit.day) * 100
    const passed = WARN_AT.find((w) => share(before) < w && share(before + 1) >= w)
    if (passed && before + 1 < limit.day) this.warn(`You have used about ${passed}% of today's free requests for ${name}: ${before + 1} of ${limit.day}, as counted by NeuroDesk.`)
    if (before + 1 === limit.day) this.warn(`That was the last free request for ${name} today, as counted by NeuroDesk.`)
  }
  /** Learns from Google's refusal. Returns true when the free requests for the day are gone. */
  refused(model: string, body: string): boolean {
    const limit = this.limits(model)
    if (!limit || !/PerDay[^"]*FreeTier/.test(body)) return false
    // Google names every limit it checks, so a short wait means the limit for one minute was the one reached.
    const delay = Number(/"retryDelay":\s*"([\d.]+)s"/.exec(body)?.[1])
    if (/PerMinute/.test(body) && delay > 0 && delay <= 60) return false
    this.store.setRequests(this.agentId, pacificDay(this.now()), model, Math.max(limit.day, this.used(model)))
    return true
  }
  list(name: (model: string) => string): FreeUse[] {
    return this.store.requests(this.agentId, pacificDay(this.now())).flatMap(({ model, requests }) => {
      const limit = this.limits(model)
      return limit ? [{ model: name(model), used: requests, limit: limit.day, resetsAt: nextDay(this.now()) }] : []
    })
  }
}

export class FreeLimitError extends Error {}
export const freeLimitText = (now: number, one: string | null): string => {
  const time = new Date(nextDay(now)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return `${one ? `The free requests for ${one}` : 'The free requests for every Gemini model NeuroDesk picks'} are used up for today. They start again at ${time}.\n\nTo carry on now, add balance in Google AI Studio (at least $5, and then Google charges for what you use)${one ? ', choose Automatic below the message box,' : ''} or switch to another agent.`
}
