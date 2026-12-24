import { useEffect, useMemo, useRef, useState } from 'react'
import { climateFor, dayPart, type Climate, type DayPart } from '@shared/season'
import { useReducedMotion, useTokens } from '@/lib/theme'
import { useApp } from '@/state/app'

type Kind = 'snow' | 'rain' | 'dust' | 'petal' | 'leaf' | 'mist'
const kindOf = (c: Climate): Kind => (c.season === 'winter' ? (c.snow ? 'snow' : 'mist') : ({ monsoon: 'rain', summer: 'dust', spring: 'petal', autumn: 'leaf' } as const)[c.season])
const COUNT: Record<Kind, number> = { snow: 70, rain: 80, dust: 34, petal: 16, leaf: 14, mist: 18 }

interface Particle { x: number; y: number; z: number; phase: number; spin: number }

/** Light that suits the hour, layered over the agent's own colours. */
const LIGHT: Record<DayPart, { tint: string; strength: number; at: string; stars: boolean }> = {
  morning: { tint: '#ffc38a', strength: 0.1, at: '88% -10%', stars: false },
  afternoon: { tint: '#ffffff', strength: 0.04, at: '50% -20%', stars: false },
  evening: { tint: '#ff9466', strength: 0.12, at: '100% 18%', stars: false },
  night: { tint: '#5a6cff', strength: 0.06, at: '80% -10%', stars: true },
  'late-night': { tint: '#000000', strength: 0.18, at: '50% 0%', stars: true }
}

export function Environment() {
  const s = useApp((state) => state.settings)
  const info = useApp((state) => state.info)
  const tokens = useTokens()
  const reduced = useReducedMotion()
  const canvas = useRef<HTMLCanvasElement>(null)
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 5 * 60_000)
    return () => clearInterval(timer)
  }, [])

  const part = dayPart(now)
  const light = LIGHT[part]
  const enabled = s.environmentEffects && !s.batterySaver && !s.highContrast
  const climate = useMemo(() => (enabled ? climateFor(now, s.region, info?.timeZone ?? '', s.season) : null), [enabled, now, s.region, s.season, info])
  const kind = climate ? kindOf(climate) : null
  const dark = s.colorMode === 'dark'
  const stars = s.timeLighting && light.stars && dark
  const calm = part === 'late-night' && s.timeLighting ? 0.4 : 1

  useEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx || !enabled || (!kind && !stars)) return
    const color = kind === 'petal' ? (dark ? '#f5b8c8' : '#d9809a') : kind === 'leaf' ? '#d98a3d' : kind === 'dust' ? (dark ? '#ffd58a' : '#c98a1e') : dark ? '#dfe8ff' : tokens.primary!
    let w = 0
    let h = 0
    const resize = (): void => {
      const dpr = Math.min(devicePixelRatio, 1.5)
      w = el.clientWidth
      h = el.clientHeight
      el.width = w * dpr
      el.height = h * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(el)

    const make = (): Particle => ({ x: Math.random(), y: Math.random(), z: 0.35 + Math.random() * 0.65, phase: Math.random() * 6.28, spin: Math.random() - 0.5 })
    let particles = kind ? Array.from({ length: Math.round(COUNT[kind] * (0.4 + s.animationIntensity) * calm) }, make) : []
    const sky = stars ? Array.from({ length: 46 }, make) : []

    let level = 1
    let lastType = 0
    const typed = (): void => void (lastType = performance.now())
    window.addEventListener('keydown', typed)

    const draw = (t: number, dt: number): void => {
      ctx.clearRect(0, 0, w, h)
      ctx.fillStyle = '#cfd8ff'
      for (const p of sky) {
        ctx.globalAlpha = (0.12 + 0.22 * p.z * (0.6 + 0.4 * Math.sin(t / 1800 + p.phase))) * level
        ctx.fillRect(p.x * w, p.y * h * 0.55, 1.4 * p.z, 1.4 * p.z)
      }
      ctx.fillStyle = color
      ctx.strokeStyle = color
      for (const p of particles) {
        const x = p.x * w
        const y = p.y * h
        switch (kind) {
          case 'snow':
            p.y += dt * 0.026 * p.z
            p.x += dt * 0.008 * Math.sin(t / 1900 + p.phase)
            ctx.globalAlpha = 0.5 * p.z * level
            ctx.beginPath()
            ctx.arc(x, y, 1.9 * p.z, 0, 6.29)
            ctx.fill()
            break
          case 'rain':
            p.y += dt * (0.55 + 0.35 * p.z)
            p.x -= dt * 0.03
            ctx.globalAlpha = 0.2 * p.z * level
            ctx.lineWidth = p.z
            ctx.beginPath()
            ctx.moveTo(x, y)
            ctx.lineTo(x + 1.6, y - 15 * p.z)
            ctx.stroke()
            break
          case 'petal':
          case 'leaf':
            p.y += dt * 0.03 * p.z
            p.x += dt * (0.012 + 0.016 * Math.sin(t / 1600 + p.phase))
            ctx.globalAlpha = 0.42 * p.z * level
            ctx.save()
            ctx.translate(x, y)
            ctx.rotate(p.phase + t / 2600 * (p.spin + 0.6))
            ctx.scale(1, 0.45 + 0.35 * Math.sin(t / 1300 + p.phase))
            ctx.beginPath()
            ctx.moveTo(-6 * p.z, 0)
            ctx.quadraticCurveTo(0, -5 * p.z, 6 * p.z, 0)
            ctx.quadraticCurveTo(0, 5 * p.z, -6 * p.z, 0)
            ctx.fill()
            ctx.restore()
            break
          default:
            p.y -= dt * 0.006 * p.z
            p.x += dt * 0.005 * Math.sin(t / 3000 + p.phase)
            ctx.globalAlpha = (kind === 'mist' ? 0.14 : 0.42) * p.z * (0.6 + 0.4 * Math.sin(t / 1500 + p.phase)) * level
            ctx.beginPath()
            ctx.arc(x, y, (kind === 'mist' ? 2.6 : 1.5) * p.z, 0, 6.29)
            ctx.fill()
        }
        if (p.y > 1.04) Object.assign(p, make(), { y: -0.03 })
        if (p.y < -0.04) Object.assign(p, make(), { y: 1.03 })
        if (p.x > 1.03) p.x = -0.02
        if (p.x < -0.03) p.x = 1.02
      }
      ctx.globalAlpha = 1
    }

    if (reduced || s.animationIntensity === 0) {
      draw(0, 0)
      return () => {
        observer.disconnect()
        window.removeEventListener('keydown', typed)
      }
    }
    let raf = 0
    let last = performance.now()
    let slow = 0
    const tick = (t: number): void => {
      raf = requestAnimationFrame(tick)
      const elapsed = t - last
      if (elapsed < 32) return // About 30 frames a second is plenty for a background.
      last = t
      const target = t - lastType < 4000 && lastType > 0 ? 0.12 : 1
      level += (target - level) * 0.03
      const before = performance.now()
      draw(t, Math.min(elapsed, 100) / 1000)
      // Shed particles on machines that struggle to draw them.
      slow = performance.now() - before > 6 ? slow + 1 : 0
      if (slow > 20 && particles.length > 10) {
        particles = particles.slice(0, Math.ceil(particles.length / 2))
        slow = 0
      }
    }
    const visibility = (): void => {
      cancelAnimationFrame(raf)
      last = performance.now()
      if (!document.hidden) raf = requestAnimationFrame(tick)
    }
    document.addEventListener('visibilitychange', visibility)
    visibility()
    return () => {
      cancelAnimationFrame(raf)
      observer.disconnect()
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('keydown', typed)
    }
  }, [enabled, kind, stars, dark, calm, reduced, s.animationIntensity, kind === 'rain' || kind === 'mist' || kind === 'snow' ? tokens.primary : null])

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" data-environment={kind ?? 'none'}>
      <div className="absolute inset-0" style={{ background: `radial-gradient(56% 46% at 14% -6%, color-mix(in srgb, var(--primary) ${dark ? 30 : 22}%, transparent), transparent 72%), radial-gradient(44% 50% at 102% 104%, color-mix(in srgb, var(--secondary) ${dark ? 26 : 16}%, transparent), transparent 74%)` }} />
      {s.timeLighting && <div className="absolute inset-0" style={{ background: `radial-gradient(60% 60% at ${light.at}, color-mix(in srgb, ${light.tint} ${light.strength * 100}%, transparent), transparent)` }} />}
      {climate?.season === 'summer' && <div className="absolute inset-0" style={{ background: 'linear-gradient(215deg, color-mix(in srgb, #ffcf7a 13%, transparent), transparent 34%)' }} />}
      {climate?.snow && <div className="absolute inset-0" style={{ boxShadow: 'inset 0 0 90px color-mix(in srgb, #cfe4ff 9%, transparent)' }} />}
      <canvas ref={canvas} className="absolute inset-0 size-full" />
    </div>
  )
}
