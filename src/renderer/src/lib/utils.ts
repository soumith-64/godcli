import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export const cn = (...inputs: ClassValue[]): string => twMerge(clsx(inputs))
export const isMac = navigator.userAgent.includes('Mac')
export const mod = isMac ? '⌘' : 'Ctrl+'
export const basename = (path: string): string => path.split(/[\\/]/).at(-1) ?? path
export const dirname = (path: string): string => path.split('/').slice(0, -1).join('/')

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' })
export function ago(time: number): string {
  const s = Math.round((time - Date.now()) / 1000)
  if (Math.abs(s) < 45) return 'just now'
  for (const [unit, size] of [['minute', 60], ['hour', 3600], ['day', 86_400], ['week', 604_800], ['month', 2_629_800], ['year', 31_557_600]].toReversed() as [Intl.RelativeTimeFormatUnit, number][]) {
    if (Math.abs(s) >= size) return relative.format(Math.round(s / size), unit)
  }
  return relative.format(Math.round(s / 60), 'minute')
}
export function duration(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`
  const s = ms / 1000
  if (s < 60) return `${s < 10 ? s.toFixed(1) : Math.round(s)} s`
  return `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`
}
export function bytes(n: number): string {
  if (n < 1024) return `${n} B`
  const units = ['KB', 'MB', 'GB']
  let v = n / 1024
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`
}
export const compact = (n: number): string => new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n)

/** Ranks paths for quick open: name matches beat folder matches, earlier and tighter matches win. */
export function fuzzy(query: string, items: string[], limit = 50): string[] {
  const q = query.toLowerCase().replaceAll(' ', '')
  if (!q) return items.slice(0, limit)
  const scored: [number, string][] = []
  for (const item of items) {
    const hay = item.toLowerCase()
    const nameAt = hay.lastIndexOf('/') + 1
    const direct = hay.indexOf(q, nameAt)
    if (direct >= 0) {
      scored.push([1000 - (direct - nameAt) * 4 - hay.length * 0.1, item])
      continue
    }
    let score = 0
    let at = -1
    let ok = true
    for (const c of q) {
      const next = hay.indexOf(c, at + 1)
      if (next < 0) {
        ok = false
        break
      }
      score += next === at + 1 ? 6 : 1
      if (next >= nameAt) score += 2
      at = next
    }
    if (ok) scored.push([score - hay.length * 0.05, item])
  }
  return scored.toSorted((a, b) => b[0] - a[0]).slice(0, limit).map((s) => s[1])
}

/** The lines of a Markdown checklist that are still open, as plain titles. */
export const checklist = (text: string): string[] =>
  [...text.matchAll(/^\s*[-*]\s+\[ \]\s+(.+)$/gm)].map((m) => m[1]!.replace(/[*_`]{1,2}(\S.*?)[*_`]{1,2}/g, '$1').trim().slice(0, 300)).filter(Boolean)
