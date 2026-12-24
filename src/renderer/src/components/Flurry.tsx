import { useEffect, useRef } from 'react'
import { useReducedMotion, useTokens } from '@/lib/theme'
import { useApp } from '@/state/app'

interface Flake { x: number; y: number; vx: number; vy: number; z: number; phase: number; hue: number }

const HEIGHT = 230
/** The message box's own width and margin, so that snow settles on it and not beside it. */
const BOX = 804
const EDGE = 24
const STEP = 4
const DEPTH = 6

/**
 * Snow that settles on the message box, or particles that float up from it. Both move away from the pointer, and a
 * sent message blows them about. Drawn behind the conversation, and held back while the person types.
 */
export function Flurry({ busy }: { busy: boolean }) {
  const kind = useApp((s) => (s.settings.environmentEffects && !s.settings.batterySaver && !s.settings.highContrast && s.settings.animationIntensity > 0 ? s.settings.chatEffect : 'off'))
  const intensity = useApp((s) => s.settings.animationIntensity)
  const dark = useApp((s) => s.settings.colorMode === 'dark')
  const tokens = useTokens()
  const reduced = useReducedMotion()
  const canvas = useRef<HTMLCanvasElement>(null)
  const gust = useRef(0)
  const shown = kind !== 'off' && !reduced
  useEffect(() => { if (busy) gust.current = 1 }, [busy])

  useEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!shown || !el || !ctx) return
    const snow = kind === 'snow'
    const colors = snow ? [dark ? '#e8f0ff' : tokens.primary!] : [tokens.primary!, tokens.accent!, tokens.secondary!]
    let w = 0
    let pile = new Float32Array(0)
    let from = 0
    const resize = (): void => {
      const dpr = Math.min(devicePixelRatio, 1.5)
      w = el.clientWidth
      el.width = w * dpr
      el.height = HEIGHT * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.lineCap = 'round'
      const wide = Math.max(0, Math.min(w, BOX) - 2 * EDGE)
      from = (w - wide) / 2
      if (pile.length !== Math.floor(wide / STEP)) pile = new Float32Array(Math.floor(wide / STEP))
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(el)

    const start = (anywhere: boolean): Flake => {
      const z = 0.4 + Math.random() * 0.6
      return { x: Math.random() * w, y: anywhere ? Math.random() * HEIGHT : snow ? -6 : HEIGHT + 6, vx: 0, vy: 0, z, phase: Math.random() * 6.28, hue: Math.floor(Math.random() * colors.length) }
    }
    let flakes = Array.from({ length: Math.round((snow ? 70 : 84) * (0.4 + intensity)) }, () => start(true))

    const pointer = { x: -999, y: -999 }
    const moved = (e: PointerEvent): void => {
      const box = el.getBoundingClientRect()
      pointer.x = e.clientX - box.left
      pointer.y = e.clientY - box.top
    }
    let typedAt = -9999
    const typed = (): void => void (typedAt = performance.now())
    window.addEventListener('pointermove', moved, { passive: true })
    window.addEventListener('keydown', typed)

    let level = 1
    const draw = (t: number, dt: number): void => {
      ctx.clearRect(0, 0, w, HEIGHT)
      if (gust.current > 0) {
        gust.current = 0
        for (const f of flakes) {
          f.vx += (Math.random() - 0.5) * 220
          f.vy -= 60 + Math.random() * 160
        }
        pile.fill(0)
      }
      for (const f of flakes) {
        const dx = f.x - pointer.x
        const dy = f.y - pointer.y
        const near = Math.hypot(dx, dy)
        if (near < 110 && near > 1) {
          const push = (1 - near / 110) * 420 * dt
          // Particles circle the pointer; snow is only brushed aside.
          f.vx += ((dx - (snow ? 0 : dy)) / near) * push
          f.vy += ((dy + (snow ? 0 : dx)) / near) * push
        }
        f.vx *= 1 - 1.8 * dt
        f.vy *= 1 - 1.8 * dt
        f.x += (f.vx + 9 * Math.sin(t / 1500 + f.phase)) * dt
        f.y += (f.vy + (snow ? 34 : -16) * f.z) * dt
        const at = Math.floor((f.x - from) / STEP)
        const ground = at >= 0 && at < pile.length ? HEIGHT - pile[at]! : HEIGHT + 8
        if (snow ? f.y >= ground : f.y < -8) {
          if (snow && ground <= HEIGHT) for (const [i, add] of [[at - 2, 0.7], [at - 1, 1.3], [at, 1.7], [at + 1, 1.3], [at + 2, 0.7]] as const) if (i >= 0 && i < pile.length) pile[i] = Math.min(DEPTH, pile[i]! + add * f.z)
          Object.assign(f, start(false))
        }
        if (f.x < -10) f.x = w + 8
        if (f.x > w + 10) f.x = -8
        // Fades in and out at the top, so that nothing ends in a hard line.
        ctx.globalAlpha = Math.max(0, Math.min(1, f.y / 90)) * f.z * level * (snow ? 0.75 : 0.95)
        if (snow) {
          ctx.fillStyle = colors[0]!
          ctx.beginPath()
          ctx.arc(f.x, f.y, 2.6 * f.z, 0, 6.29)
          ctx.fill()
        } else {
          const angle = Math.atan2(f.vy - 13, f.vx + 9 * Math.sin(t / 1500 + f.phase))
          const long = 1.6 + Math.min(6, Math.hypot(f.vx, f.vy) / 24)
          ctx.strokeStyle = colors[f.hue]!
          ctx.lineWidth = 3.2 * f.z
          ctx.beginPath()
          ctx.moveTo(f.x - Math.cos(angle) * long, f.y - Math.sin(angle) * long)
          ctx.lineTo(f.x + Math.cos(angle) * long, f.y + Math.sin(angle) * long)
          ctx.stroke()
        }
      }
      if (snow && pile.length > 1) {
        for (let i = 0; i < pile.length; i++) {
          const brushed = HEIGHT - pointer.y < 26 && pointer.y < HEIGHT + 14 && Math.abs(from + i * STEP - pointer.x) < 22
          pile[i] = Math.max(0, pile[i]! - (brushed ? 30 : 0.03) * dt)
          const beside = ((pile[i - 1] ?? 0) + (pile[i + 1] ?? 0)) / 2
          pile[i]! += (beside - pile[i]!) * Math.min(1, 0.7 * dt)
        }
        ctx.globalAlpha = 0.8 * level
        ctx.fillStyle = colors[0]!
        ctx.beginPath()
        ctx.moveTo(from, HEIGHT)
        for (let i = 0; i < pile.length; i++) ctx.lineTo(from + i * STEP, HEIGHT - pile[i]!)
        ctx.lineTo(from + pile.length * STEP, HEIGHT)
        ctx.fill()
      }
      ctx.globalAlpha = 1
    }

    let raf = 0
    let last = performance.now()
    let slow = 0
    const tick = (t: number): void => {
      raf = requestAnimationFrame(tick)
      const elapsed = t - last
      if (elapsed < 30) return // About 30 frames a second is plenty.
      last = t
      level += ((t - typedAt < 1500 ? 0.25 : 1) - level) * 0.08
      const before = performance.now()
      draw(t, Math.min(elapsed, 80) / 1000)
      slow = performance.now() - before > 8 ? slow + 1 : 0
      if (slow > 15 && flakes.length > 10) {
        flakes = flakes.slice(0, Math.ceil(flakes.length / 2))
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
      window.removeEventListener('pointermove', moved)
      window.removeEventListener('keydown', typed)
    }
  }, [shown, kind, dark, intensity, tokens.primary, tokens.accent, tokens.secondary])

  return shown ? <canvas ref={canvas} aria-hidden="true" data-flurry={kind} className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 w-full" style={{ height: HEIGHT }} /> : null
}
