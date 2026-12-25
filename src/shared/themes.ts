import type { AgentInfo, CustomAgent, Settings, ThemeId } from './types'

export interface Palette {
  primary: string
  accent: string
  secondary: string
  background: string
}

export const PALETTES: Record<ThemeId, Palette & { name: string }> = {
  neurodesk: { name: 'Linkit', primary: '#8B7CF6', accent: '#7DB2FF', secondary: '#5B6BF0', background: '#0C0C11' },
  claude: { name: 'Claude', primary: '#D97757', accent: '#FF845E', secondary: '#B94B38', background: '#110E0D' },
  codex: { name: 'Codex', primary: '#10A37F', accent: '#34D399', secondary: '#0D9488', background: '#090F0E' },
  gemini: { name: 'Gemini', primary: '#4285F4', accent: '#60A5FA', secondary: '#8B5CF6', background: '#090D18' },
  copilot: { name: 'Copilot', primary: '#8957E5', accent: '#A78BFA', secondary: '#5B5BD6', background: '#0E0B16' },
  muse: { name: 'Muse', primary: '#D6549A', accent: '#F28ABF', secondary: '#A8409A', background: '#110B10' },
  ollama: { name: 'Local', primary: '#D4D4D8', accent: '#94A3B8', secondary: '#71717A', background: '#0B0B0D' }
}

type Rgb = [number, number, number]
const parse = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb
const format = (rgb: Rgb): string => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`

/** `amount` of `b` mixed into `a`. */
export function mix(a: string, b: string, amount: number): string {
  const [x, y] = [parse(a), parse(b)]
  return format(x.map((v, i) => v + (y[i]! - v) * amount) as Rgb)
}
function luminance(hex: string): number {
  const [r, g, b] = parse(hex).map((v) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as Rgb
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].toSorted((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}
/** Moves a colour towards black or white until it is readable on the given background. */
export function readable(color: string, background: string, ratio: number): string {
  const target = luminance(background) > 0.4 ? '#000000' : '#ffffff'
  for (let amount = 0; amount <= 1; amount += 0.05) {
    const candidate = mix(color, target, amount)
    if (contrast(candidate, background) >= ratio) return candidate
  }
  return target
}

/** Every colour the interface uses, derived from four palette colours. */
export function deriveTokens(p: Palette, mode: 'dark' | 'light', highContrast = false): Record<string, string> {
  const dark = mode === 'dark'
  const base = dark ? p.background : mix('#f6f6f7', p.primary, 0.05)
  const ink = dark ? '#ffffff' : '#0b0b0d'
  const surface = dark ? mix(p.background, '#ffffff', 0.035) : '#ffffff'
  const raised = dark ? mix(p.background, '#ffffff', 0.075) : mix('#ffffff', p.primary, 0.03)
  const text = mix(ink, p.primary, 0.05)
  const strong = highContrast ? 7 : 4.6
  // The surface with the least contrast: whatever reads there reads everywhere.
  const hardest = dark ? raised : base
  return {
    bg: base,
    surface,
    raised,
    line: mix(surface, ink, highContrast ? 0.34 : dark ? 0.1 : 0.12),
    text,
    'text-2': readable(mix(text, base, dark ? 0.3 : 0.32), hardest, highContrast ? 9 : 6),
    'text-3': readable(mix(text, base, 0.5), hardest, strong),
    primary: p.primary,
    accent: p.accent,
    secondary: p.secondary,
    'accent-text': readable(p.accent, hardest, strong),
    'on-primary': contrast(p.primary, '#ffffff') >= contrast(p.primary, '#0b0b0d') ? '#ffffff' : '#0b0b0d',
    ok: readable(dark ? '#4ade80' : '#15803d', hardest, strong),
    warn: readable(dark ? '#fbbf24' : '#a15c00', hardest, strong),
    danger: readable(dark ? '#f87171' : '#c42626', hardest, strong)
  }
}

export function paletteFor(agentId: string, settings: Pick<Settings, 'theme' | 'customAgents'>, agents: Pick<AgentInfo, 'id' | 'theme'>[]): Palette {
  if (settings.theme !== 'auto') return PALETTES[settings.theme]
  const custom: CustomAgent | undefined = settings.customAgents.find((a) => a.id === agentId)
  if (custom?.palette) return custom.palette
  return PALETTES[agents.find((a) => a.id === agentId)?.theme ?? 'neurodesk']
}
