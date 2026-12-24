import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useApp } from '@/state/app'

const ICON = {
  info: <Info size={15} className="text-accent-text" />, success: <CircleCheck size={15} className="text-ok" />,
  warn: <TriangleAlert size={15} className="text-warn" />, error: <CircleAlert size={15} className="text-danger" />
}
export function Toasts() {
  const toasts = useApp((s) => s.toasts)
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 z-[95] flex w-80 flex-col gap-2">
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <motion.div key={t.id} layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 24 }} transition={{ duration: 0.18 }} className="pointer-events-auto flex items-start gap-2.5 rounded-lg border border-line bg-raised p-3 shadow-xl">
            <span className="mt-0.5">{ICON[t.level]}</span>
            <p className="selectable min-w-0 flex-1 [overflow-wrap:anywhere]">{t.text}</p>
            <button type="button" aria-label="Dismiss" onClick={() => useApp.getState().dismiss(t.id)} className="text-text-3 hover:text-text"><X size={14} /></button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
