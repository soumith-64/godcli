import { describe, expect, it } from 'vitest'
import { climateFor, dayPart, guessRegion, REGIONS } from '../../src/shared/season'
import { contrast, deriveTokens, PALETTES } from '../../src/shared/themes'

describe('themes', () => {
  const cases = Object.entries(PALETTES).flatMap(([id, p]) => (['dark', 'light'] as const).flatMap((mode) => [false, true].map((high) => ({ id, p, mode, high }))))
  it.each(cases)('$id is readable in $mode mode, high contrast $high', ({ p, mode, high }) => {
    const t = deriveTokens(p, mode, high)
    for (const surface of ['bg', 'surface', 'raised']) {
      for (const text of ['text', 'text-2', 'text-3', 'accent-text', 'ok', 'warn', 'danger']) expect(contrast(t[text]!, t[surface]!), `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5)
    }
    expect(contrast(t['on-primary']!, t.primary!)).toBeGreaterThanOrEqual(4.5)
  })
  it('uses the exact colours from the brief', () => {
    expect(PALETTES.claude).toMatchObject({ primary: '#D97757', accent: '#FF845E', secondary: '#B94B38' })
    expect(PALETTES.codex).toMatchObject({ primary: '#10A37F', accent: '#34D399', secondary: '#0D9488' })
  })
})

describe('seasons', () => {
  const at = (month: number): Date => new Date(2026, month - 1, 15, 12)
  it('follows Indian calendars and never shows snow where it does not fall', () => {
    expect(guessRegion('Asia/Kolkata')).toBe('IN')
    expect(climateFor(at(7), 'auto', 'Asia/Kolkata', 'auto')).toEqual({ season: 'monsoon', snow: false })
    expect(climateFor(at(12), 'auto', 'Asia/Kolkata', 'auto')).toEqual({ season: 'winter', snow: false })
    expect(climateFor(at(11), 'IN-TN', 'Asia/Kolkata', 'auto')!.season).toBe('monsoon')
    expect(climateFor(at(1), 'IN-HP', 'Asia/Kolkata', 'auto')).toEqual({ season: 'winter', snow: true })
  })
  it('turns the year around in the southern hemisphere', () => {
    expect(climateFor(at(1), 'auto', 'Australia/Sydney', 'auto')!.season).toBe('summer')
    expect(climateFor(at(1), 'auto', 'Europe/London', 'auto')!.season).toBe('winter')
  })
  it('has twelve months everywhere and honours the off switch', () => {
    for (const r of REGIONS) expect(r.months.filter(Boolean)).toHaveLength(12)
    expect(climateFor(at(1), 'auto', 'Asia/Kolkata', 'none')).toBeNull()
  })
  it('names parts of the day', () => expect([3, 8, 13, 18, 21, 23].map((h) => dayPart(new Date(2026, 0, 1, h)))).toEqual(['late-night', 'morning', 'afternoon', 'evening', 'night', 'late-night']))
})
