import type { Season } from './types'

export interface Region {
  id: string
  name: string
  /** One season per month, January first. */
  months: Season[]
  /** False where snowfall would look out of place. */
  snow: boolean
}

const seasons = (code: string): Season[] => [...code].map((c) => ({ w: 'winter', p: 'spring', s: 'summer', a: 'autumn', m: 'monsoon' })[c] as Season)

export const REGIONS: Region[] = [
  { id: 'north', name: 'Northern temperate', months: seasons('wwpppsssaaaw'), snow: true },
  { id: 'south', name: 'Southern temperate', months: seasons('ssaaawwwppps'), snow: false },
  { id: 'IN', name: 'India', months: seasons('wwsssmmmmaaw'), snow: false },
  // The north-east monsoon brings most of the rain here, from October to December.
  { id: 'IN-TN', name: 'India: Tamil Nadu and Puducherry', months: seasons('wpssssssammm'), snow: false },
  { id: 'IN-KL', name: 'India: Kerala and coastal Karnataka', months: seasons('wpsssmmmmmaw'), snow: false },
  { id: 'IN-NE', name: 'India: North East', months: seasons('wwppmmmmmaaw'), snow: false },
  { id: 'IN-HP', name: 'India: Himalayan states', months: seasons('wwppssmmmaaw'), snow: true },
  { id: 'tropical', name: 'Tropical', months: seasons('mmssssssssmm'), snow: false }
]

/** A first guess from the system time zone. No location is requested. */
export function guessRegion(timeZone: string): string {
  if (/^Asia\/(Kolkata|Calcutta|Colombo)$/.test(timeZone)) return 'IN'
  if (/^(Australia|Antarctica)\/|^Pacific\/(Auckland|Chatham)|^America\/(Argentina\/|Sao_Paulo|Santiago|Montevideo|Buenos_Aires)|^Africa\/(Johannesburg|Maseru|Mbabane|Windhoek)/.test(timeZone)) return 'south'
  if (/^Asia\/(Singapore|Kuala_Lumpur|Jakarta|Manila|Bangkok|Ho_Chi_Minh|Saigon|Dhaka)|^Pacific\/(Honolulu|Fiji|Guam)|^America\/(Bogota|Caracas|Panama|Puerto_Rico)|^Africa\/(Lagos|Nairobi|Accra|Abidjan)/.test(timeZone)) return 'tropical'
  return 'north'
}

export interface Climate {
  season: Season
  snow: boolean
}
export function climateFor(date: Date, region: string, timeZone: string, override: 'auto' | 'none' | Season): Climate | null {
  if (override === 'none') return null
  if (override !== 'auto') return { season: override, snow: override === 'winter' }
  const id = region === 'auto' ? guessRegion(timeZone) : region
  const found = REGIONS.find((r) => r.id === id) ?? REGIONS[0]!
  const season = found.months[date.getMonth()]!
  return { season, snow: season === 'winter' && found.snow }
}

export type DayPart = 'morning' | 'afternoon' | 'evening' | 'night' | 'late-night'
export function dayPart(date: Date): DayPart {
  const h = date.getHours()
  if (h < 5) return 'late-night'
  if (h < 11) return 'morning'
  if (h < 17) return 'afternoon'
  if (h < 20) return 'evening'
  return h < 23 ? 'night' : 'late-night'
}
