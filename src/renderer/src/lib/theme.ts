import { useEffect, useMemo, useState } from 'react'
import { deriveTokens, paletteFor } from '@shared/themes'
import { selectActiveAgent, useApp } from '@/state/app'

const media = window.matchMedia('(prefers-reduced-motion: reduce)')

export function useReducedMotion(): boolean {
  const setting = useApp((s) => s.settings.reducedMotion)
  const [system, setSystem] = useState(media.matches)
  useEffect(() => {
    const update = (): void => setSystem(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return setting === 'on' || (setting === 'system' && system)
}

/** The current colours as plain values, for code that cannot read CSS variables (Monaco, xterm, canvas). */
export function useTokens(): Record<string, string> {
  const agent = useApp(selectActiveAgent)
  const agents = useApp((s) => s.agents)
  const theme = useApp((s) => s.settings.theme)
  const customAgents = useApp((s) => s.settings.customAgents)
  const mode = useApp((s) => s.settings.colorMode)
  const highContrast = useApp((s) => s.settings.highContrast)
  return useMemo(() => deriveTokens(paletteFor(agent, { theme, customAgents }, agents), mode, highContrast), [agent, agents, theme, customAgents, mode, highContrast])
}

/** NeuroSense: writes the active palette to the root element. Colours are registered properties, so they fade. */
export function useApplyTheme(): void {
  const tokens = useTokens()
  const mode = useApp((s) => s.settings.colorMode)
  const transparency = useApp((s) => s.settings.transparency && !s.settings.highContrast)
  const reduced = useReducedMotion()
  useEffect(() => {
    const root = document.documentElement
    for (const [name, value] of Object.entries(tokens)) root.style.setProperty(`--${name}`, value)
  }, [tokens])
  useEffect(() => {
    const root = document.documentElement
    root.dataset.mode = mode
    root.dataset.motion = reduced ? 'off' : 'on'
    root.style.setProperty('--pane-alpha', transparency ? '84%' : '100%')
  }, [mode, reduced, transparency])
}
