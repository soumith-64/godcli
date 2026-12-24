import { CircleAlert, ExternalLink, Globe, Monitor, RotateCw, Smartphone, Tablet } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { fileUrl, toPreviewUrl } from '@shared/preview'
import { api, errorText } from '@/lib/api'
import { Button, Empty, IconButton } from '@/components/ui'
import { FileGlyph } from '@/components/marks'
import { cn } from '@/lib/utils'
import { useApp } from '@/state/app'
import { isPage, openPreview, usePreview } from '@/state/preview'

const SIZES: [string, number | null, ReactNode][] = [['Full width', null, <Monitor size={14} key="m" />], ['Tablet, 768 wide', 768, <Tablet size={14} key="t" />], ['Phone, 390 wide', 390, <Smartphone size={14} key="s" />]]

/** A page of the project, or a server on this computer, in a frame that cannot reach the app. */
export default function Preview({ url }: { url: string }) {
  const project = useApp((s) => s.project)!
  const files = useApp((s) => s.files)
  const { round, problems, reload } = usePreview()
  const [width, setWidth] = useState<number | null>(null)
  const shown = url.startsWith(`preview://${project.id}/`) ? decodeURIComponent(url.slice(`preview://${project.id}/`.length)) : url
  const [typed, setTyped] = useState(shown)
  useEffect(() => setTyped(shown), [shown])
  const pages = files.filter(isPage).slice(0, 12)
  const go = (): void => {
    const next = toPreviewUrl(project.id, typed)
    if (next) openPreview(next)
    else useApp.getState().notify('info', 'The preview shows pages from this project and servers on this computer, such as localhost:3000.')
  }
  const ask = (): void => {
    const list = problems.map((p) => `- ${p.message}${p.source ? ` (${p.source.replace(`preview://${project.id}/`, '')}:${p.line})` : ''}`).join('\n')
    const text = `The page ${shown} reports ${problems.length === 1 ? 'this error' : 'these errors'} in the preview. Find the cause and fix it.\n\n${list}`
    const { tabs, splitTab, activeTab, conversations, newConversation, patchConversation } = useApp.getState()
    const chat = tabs.find((t) => t.type === 'chat' && (t.id === activeTab || t.id === splitTab))
    const open = chat?.type === 'chat' ? conversations.find((c) => c.id === chat.conversationId) : undefined
    // What the person has begun to write is never replaced.
    if (open && !document.querySelector<HTMLTextAreaElement>('textarea[aria-label=Message]')?.value.trim()) void patchConversation(open.id, { draft: text }).then(() => window.dispatchEvent(new CustomEvent('neurodesk:draft', { detail: { id: open.id, text } })))
    else void newConversation(undefined, text)
  }
  return (
    <div className="flex h-full flex-col">
      <form className="flex h-9 shrink-0 items-center gap-1 border-b border-line px-1.5" onSubmit={(e) => { e.preventDefault(); go() }}>
        <IconButton label="Load again" disabled={!url} onClick={reload}><RotateCw size={14} /></IconButton>
        <input aria-label="Address" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="index.html or localhost:3000" spellCheck={false} className="h-6 min-w-0 flex-1 rounded-md border border-line bg-bg/40 px-2 font-mono text-xs" />
        {SIZES.map(([label, size, icon]) => <IconButton key={label} label={label} active={width === size} onClick={() => setWidth(size)}>{icon}</IconButton>)}
        <IconButton label="Open in your browser" disabled={!url} onClick={() => void api('preview:external', project.id, url).catch((e: unknown) => useApp.getState().notify('error', errorText(e)))}><ExternalLink size={14} /></IconButton>
      </form>
      {url ? (
        <div className={cn('min-h-0 flex-1 overflow-auto', width && 'bg-bg/60 p-3')}>
          <iframe key={`${url} ${round}`} title={`Preview of ${shown}`} src={url} sandbox="allow-scripts allow-same-origin allow-forms allow-popups" referrerPolicy="no-referrer" className={cn('mx-auto block h-full border-0 bg-white', width && 'rounded-lg shadow-lg')} style={{ width: width ?? '100%' }} />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <Empty icon={<Globe size={20} />} title="See the web page you are building">Ask an agent for a web page, or type the address of a server on this computer. Pages load again when their files change.</Empty>
          {pages.length > 0 && <ul aria-label="Pages in this project" className="mx-auto max-w-sm px-4 pb-6">{pages.map((p) => <li key={p}><button type="button" className="row" onClick={() => openPreview(fileUrl(project.id, p))}><FileGlyph path={p} /><span className="truncate">{p}</span></button></li>)}</ul>}
        </div>
      )}
      {problems.length > 0 && (
        <div role="status" className="flex shrink-0 items-center gap-2 border-t border-danger/40 bg-danger/8 px-3 py-1.5 text-xs">
          <CircleAlert size={14} className="shrink-0 text-danger" /><span className="min-w-0 flex-1 truncate" title={problems.map((p) => p.message).join('\n')}>{problems.length === 1 ? problems[0]!.message : `${problems.length} errors on this page: ${problems[0]!.message}`}</span>
          <Button size="sm" onClick={ask}>Ask the agent to fix it</Button>
        </div>
      )}
    </div>
  )
}
