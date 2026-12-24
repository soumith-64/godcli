import { cn } from '@/lib/utils'
import { useApp } from '@/state/app'
import type { AgentSetup } from '@shared/types'
import { paletteFor } from '@shared/themes'

/** NeuroDesk's mark: two linked cells, one signal passing between them. */
export function Logo({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M6.2 17.4V8.3c0-2.6 3-3.7 4.6-1.7l2.4 3 2.4 3.2c1.5 1.9 2.2 3.6 2.2 3.6" stroke="var(--primary)" strokeWidth="2.3" strokeLinecap="round" />
      <path d="M17.8 6.6v5.2" stroke="var(--accent)" strokeWidth="2.3" strokeLinecap="round" />
      <circle cx="6.2" cy="18" r="2.9" fill="var(--primary)" />
      <circle cx="17.8" cy="5.6" r="2.4" fill="var(--accent)" />
      <circle cx="17.8" cy="17.6" r="2.4" fill="var(--secondary)" />
    </svg>
  )
}

/**
 * NeuroDesk's own glyph for an agent. Provider logos are trademarks, so agents are told apart by
 * letters and their theme colour instead.
 */
export function AgentGlyph({ id, size = 18, className }: { id: string; size?: number; className?: string }) {
  const agents = useApp((s) => s.agents)
  const customAgents = useApp((s) => s.settings.customAgents)
  const p = paletteFor(id, { theme: 'auto', customAgents }, agents)
  const light = useApp((s) => s.settings.colorMode === 'light')
  const name = agents.find((a) => a.id === id)?.name ?? id
  return (
    <span aria-hidden="true" data-glyph className={cn('grid shrink-0 place-items-center rounded-[28%] font-semibold', className)} style={{ width: size, height: size, fontSize: size * (name in LETTERS ? 0.47 : 0.56), lineHeight: 1, letterSpacing: '-0.03em', color: light ? `color-mix(in srgb, ${p.primary} 55%, black)` : p.accent, background: `color-mix(in srgb, ${p.primary} 24%, transparent)`, boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${p.primary} 45%, transparent)` }}>
      {LETTERS[name] ?? name[0]?.toUpperCase()}
    </span>
  )
}

/** Agents whose first letters clash. */
const LETTERS: Record<string, string> = { 'Claude Code': 'Cl', Codex: 'Cx', Claude: 'Ca', 'Gemini CLI': 'Gc', 'GitHub Copilot': 'Cp', OpenAI: 'Oa', Ollama: 'Ol', OpenRouter: 'Or' }

/** Why an agent cannot be used yet. */
export const missingText = (a: { setup: AgentSetup }): string => (a.setup === 'key' ? 'Needs a key' : 'Not installed')

export type AgentState = 'idle' | 'working' | 'waiting' | 'error' | 'done' | 'offline'
const STATE: Record<AgentState, string> = {
  idle: 'bg-ok animate-breathe', working: 'bg-accent animate-pulse', waiting: 'bg-warn animate-pulse', error: 'bg-danger', done: 'bg-ok animate-[ping-once_700ms_ease-out]', offline: 'bg-text-3/50'
}
export const StateDot = ({ state, className }: { state: AgentState; className?: string }) => <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', STATE[state], className)} />

export function FileGlyph({ path }: { path: string }) {
  const ext = path.split('.').at(-1)?.toLowerCase() ?? ''
  const [label, color] = GLYPHS[ext] ?? ['·', 'var(--text-3)']
  return <span aria-hidden="true" className="w-4 shrink-0 text-center font-mono text-[9px] font-bold tracking-tighter" style={{ color }}>{label}</span>
}
const GLYPHS: Record<string, [string, string]> = {
  ts: ['TS', '#5b9bd5'], tsx: ['TX', '#5b9bd5'], js: ['JS', '#d9b64a'], jsx: ['JX', '#d9b64a'], mjs: ['JS', '#d9b64a'], cjs: ['JS', '#d9b64a'], json: ['{}', '#d9b64a'],
  py: ['PY', '#6fa8d6'], rs: ['RS', '#d08a5f'], go: ['GO', '#5fc2d3'], swift: ['SW', '#e5765a'], java: ['JV', '#d9824a'], kt: ['KT', '#a67bd9'], rb: ['RB', '#d95c5c'], php: ['PH', '#8f8fd6'],
  c: ['C', '#7a9cc6'], h: ['H', '#7a9cc6'], cpp: ['C+', '#7a9cc6'], cs: ['C#', '#8dbb6b'], css: ['#', '#6b8fe0'], scss: ['#', '#d17ba6'], html: ['<>', '#df7a52'], vue: ['V', '#5fbf8f'], svelte: ['S', '#e5693f'],
  md: ['M', '#9aa7b5'], sql: ['SQ', '#c78fd1'], sh: ['$', '#7fbf7f'], yml: ['Y', '#c97f86'], yaml: ['Y', '#c97f86'], toml: ['T', '#b08d6f'], svg: ['◇', '#e0a54e'], png: ['▣', '#9fc27c'], jpg: ['▣', '#9fc27c'], webp: ['▣', '#9fc27c'], pdf: ['P', '#d95c5c']
}
