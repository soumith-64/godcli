import { Crop, Pencil, Square, Undo2 } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import type { ScreenSource } from '@shared/types'
import { api, errorText } from '@/lib/api'
import { Button, Dialog, IconButton } from './ui'

type Tool = 'crop' | 'draw' | 'box'
type Point = { x: number; y: number }
type Mark = { tool: 'draw'; points: Point[] } | { tool: 'box'; from: Point; to: Point }
interface Area { x: number; y: number; width: number; height: number }
const area = (a: Point, b: Point): Area => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) })

/** Picks a screen or window, then lets the person cut and mark the picture before it is attached. */
export function Screenshot({ onDone, onClose }: { onDone: (file: File) => void; onClose: () => void }) {
  const [sources, setSources] = useState<ScreenSource[] | null>(null)
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { api('screen:sources').then(setSources).catch((e: unknown) => setError(errorText(e))) }, [])
  const pick = async (id: string): Promise<void> => {
    try {
      const picture = new Image()
      picture.src = `data:image/png;base64,${await api('screen:capture', id)}`
      await picture.decode()
      setImage(picture)
    } catch (e) {
      setError(errorText(e))
    }
  }
  return (
    <Dialog wide open onClose={onClose} title="Attach a screenshot" description={image ? 'Drag to cut, draw or box. Only what you attach is sent.' : 'Choose what to picture.'}>
      {error && <p role="alert" className="text-danger">{error}</p>}
      {!image && !error && (sources ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {sources.map((s) => <button key={s.id} type="button" onClick={() => void pick(s.id)} className="overflow-hidden rounded-lg border border-line text-left hover:border-accent"><img src={s.preview} alt="" className="h-28 w-full bg-bg object-contain" /><span className="block truncate px-2 py-1.5 text-xs">{s.name}</span></button>)}
          {sources.length === 0 && <p className="col-span-full text-text-2">Nothing can be pictured right now.</p>}
        </div>
      ) : <p className="text-text-3">Looking for windows…</p>)}
      {image && <Mark image={image} onDone={onDone} />}
    </Dialog>
  )
}

function Mark({ image, onDone }: { image: HTMLImageElement; onDone: (file: File) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [tool, setTool] = useState<Tool>('crop')
  const [marks, setMarks] = useState<Mark[]>([])
  const [cut, setCut] = useState<Area | null>(null)
  const drag = useRef<Point[] | null>(null)
  const stroke = Math.max(3, image.naturalWidth / 400)

  const paint = (target: HTMLCanvasElement, list: Mark[], shade: Area | null): void => {
    const g = target.getContext('2d')!
    g.drawImage(image, 0, 0)
    g.strokeStyle = '#ff3b30'
    g.lineWidth = stroke
    g.lineCap = g.lineJoin = 'round'
    for (const m of list) {
      g.beginPath()
      if (m.tool === 'draw') for (const p of m.points) g.lineTo(p.x, p.y)
      else {
        const a = area(m.from, m.to)
        g.rect(a.x, a.y, a.width, a.height)
      }
      g.stroke()
    }
    if (!shade) return
    g.fillStyle = 'rgb(0 0 0 / 0.55)'
    g.beginPath()
    g.rect(0, 0, target.width, target.height)
    g.rect(shade.x, shade.y, shade.width, shade.height)
    g.fill('evenodd')
  }
  useEffect(() => paint(canvas.current!, marks, cut), [marks, cut])

  const at = (e: PointerEvent): Point => {
    const box = canvas.current!.getBoundingClientRect()
    return { x: ((e.clientX - box.left) / box.width) * image.naturalWidth, y: ((e.clientY - box.top) / box.height) * image.naturalHeight }
  }
  const current = (): Mark | null => {
    const points = drag.current
    if (!points || tool === 'crop') return null
    return tool === 'draw' ? { tool, points } : { tool, from: points[0]!, to: points.at(-1)! }
  }
  const move = (e: PointerEvent): void => {
    if (!drag.current) return
    drag.current.push(at(e))
    if (tool === 'crop') setCut(area(drag.current[0]!, drag.current.at(-1)!))
    else paint(canvas.current!, [...marks, current()!], cut)
  }
  const up = (): void => {
    const mark = current()
    if (mark && drag.current!.length > 1) setMarks([...marks, mark])
    if (tool === 'crop' && (!cut || cut.width < 8 || cut.height < 8)) setCut(null)
    drag.current = null
  }
  const attach = (): void => {
    const full = document.createElement('canvas')
    full.width = image.naturalWidth
    full.height = image.naturalHeight
    paint(full, marks, null)
    const from = cut ?? { x: 0, y: 0, width: full.width, height: full.height }
    // Models read pictures up to about 2000 pixels; anything larger only costs more.
    const scale = Math.min(1, 2000 / Math.max(from.width, from.height))
    const out = document.createElement('canvas')
    out.width = Math.round(from.width * scale)
    out.height = Math.round(from.height * scale)
    out.getContext('2d')!.drawImage(full, from.x, from.y, from.width, from.height, 0, 0, out.width, out.height)
    out.toBlob((blob) => { if (blob) onDone(new File([blob], 'Screenshot.png', { type: 'image/png' })) }, 'image/png')
  }
  const tools: [Tool, string, typeof Crop][] = [['crop', 'Cut', Crop], ['draw', 'Draw', Pencil], ['box', 'Box', Square]]
  return (
    <div>
      <div className="mb-2 flex items-center gap-1">
        {tools.map(([id, label, Icon]) => <Button key={id} size="sm" variant="ghost" aria-pressed={tool === id} className={tool === id ? 'bg-primary/16 text-accent-text' : ''} onClick={() => setTool(id)}><Icon size={13} />{label}</Button>)}
        <IconButton label="Take back the last mark" disabled={marks.length === 0 && !cut} onClick={() => (marks.length ? setMarks(marks.slice(0, -1)) : setCut(null))}><Undo2 size={14} /></IconButton>
        <span className="flex-1" /><Button variant="primary" onClick={attach}>Attach</Button>
      </div>
      <canvas ref={canvas} width={image.naturalWidth} height={image.naturalHeight} aria-label="Screenshot" className="mx-auto max-h-[52vh] max-w-full cursor-crosshair touch-none rounded-md border border-line"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = [at(e)] }} onPointerMove={move} onPointerUp={up} />
    </div>
  )
}
