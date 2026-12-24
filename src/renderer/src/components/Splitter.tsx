import type { PointerEvent } from 'react'
import { useApp } from '@/state/app'
import type { LayoutState } from '@shared/types'

type Key = 'sidebarWidth' | 'intelWidth' | 'bottomHeight'
const LIMITS: Record<Key, [number, number]> = { sidebarWidth: [180, 560], intelWidth: [220, 560], bottomHeight: [120, 900] }

/** The gap between two panes, which doubles as the handle that resizes them. */
export function Splitter({ target, label }: { target: Key; label: string }) {
  const horizontal = target === 'bottomHeight'
  const direction = target === 'sidebarWidth' ? 1 : -1
  const value = useApp((s) => s.settings.layout[target])
  const resize = (next: number): void => {
    const [min, max] = LIMITS[target]
    const room = horizontal ? window.innerHeight - 260 : window.innerWidth / 2.4
    useApp.getState().setLayout({ [target]: Math.round(Math.min(Math.max(next, min), max, Math.max(room, min))) } as Partial<LayoutState>)
  }
  const down = (e: PointerEvent<HTMLDivElement>): void => {
    const start = horizontal ? e.clientY : e.clientX
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    const move = (m: globalThis.PointerEvent): void => resize(value + ((horizontal ? m.clientY : m.clientX) - start) * direction)
    const up = (): void => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('lostpointercapture', up)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('lostpointercapture', up)
  }
  return (
    <div
      role="separator" tabIndex={0} aria-label={label} aria-orientation={horizontal ? 'horizontal' : 'vertical'} aria-valuenow={value} aria-valuemin={LIMITS[target][0]} aria-valuemax={LIMITS[target][1]}
      onPointerDown={down}
      onKeyDown={(e) => {
        const step = { ArrowLeft: -16, ArrowUp: -16, ArrowRight: 16, ArrowDown: 16 }[e.key]
        if (step) resize(value + step * direction)
      }}
      className={`group relative shrink-0 touch-none rounded-full ${horizontal ? 'h-1.5 w-full cursor-row-resize' : 'w-1.5 cursor-col-resize'}`}
    >
      <span className={`absolute rounded-full bg-accent opacity-0 transition-opacity group-hover:opacity-70 group-active:opacity-100 ${horizontal ? 'inset-x-[42%] top-0.5 h-0.5' : 'inset-y-[42%] left-0.5 w-0.5'}`} />
    </div>
  )
}
