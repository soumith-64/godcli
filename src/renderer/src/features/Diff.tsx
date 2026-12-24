import { Columns2, Rows2, Undo2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { DiffContent } from '@shared/types'
import { api, errorText } from '@/lib/api'
import { useTokens } from '@/lib/theme'
import { useApp, type Tab } from '@/state/app'
import { useChats } from '@/state/chat'
import { Button, Empty, IconButton } from '@/components/ui'
import { AgentGlyph } from '@/components/marks'
import { useRevert } from './changes'
import { applyMonacoTheme, monaco } from './monaco'

export default function Diff({ tab }: { tab: Extract<Tab, { type: 'diff' }> }) {
  const project = useApp((s) => s.project)!
  const settings = useApp((s) => s.settings)
  const git = useApp((s) => s.git)
  const agents = useApp((s) => s.agents)
  const tokens = useTokens()
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<monaco.editor.IStandaloneDiffEditor | null>(null)
  const [diff, setDiff] = useState<DiffContent | null>(null)
  const [error, setError] = useState('')
  const [split, setSplit] = useState(true)
  const source = tab.source
  const change = useChats((s) => ('change' in source ? Object.values(s.chats).flatMap((c) => c.changes).find((c) => c.id === source.change) : undefined))
  const revert = useRevert()
  const live = 'git' in source ? git : null

  useEffect(() => {
    let stale = false
    const request = 'change' in source ? api('changes:diff', source.change) : 'copy' in source ? api('copy:diff', source.copy, source.path) : api('git:diff', project.id, source.git, source.staged)
    request.then((d) => { if (!stale) setDiff(d) }).catch((e: unknown) => { if (!stale) setError(errorText(e)) })
    return () => { stale = true }
  }, [source, project.id, live])
  useEffect(() => applyMonacoTheme(tokens, settings.colorMode), [tokens, settings.colorMode])
  useEffect(() => {
    if (!host.current) return
    const instance = monaco.editor.createDiffEditor(host.current, {
      theme: 'neurosense', readOnly: true, automaticLayout: true, fontFamily: "'JetBrains Mono Variable', monospace", fontSize: settings.editorFontSize, minimap: { enabled: false }, scrollBeyondLastLine: false,
      hideUnchangedRegions: { enabled: true }, renderOverviewRuler: false, padding: { top: 8 }
    })
    editor.current = instance
    return () => {
      const model = instance.getModel()
      instance.dispose()
      model?.original.dispose()
      model?.modified.dispose()
    }
  }, [settings.editorFontSize])
  useEffect(() => {
    if (!diff || !editor.current) return
    const old = editor.current.getModel()
    const uri = (side: string): monaco.Uri => monaco.Uri.from({ scheme: 'diff', authority: crypto.randomUUID(), path: `/${side}/${diff.path}` })
    editor.current.setModel({ original: monaco.editor.createModel(diff.before, undefined, uri('before')), modified: monaco.editor.createModel(diff.after, undefined, uri('after')) })
    old?.original.dispose()
    old?.modified.dispose()
  }, [diff])
  useEffect(() => editor.current?.updateOptions({ renderSideBySide: split }), [split])

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line pr-2 pl-3 text-xs text-text-3">
        <span className="selectable min-w-0 truncate text-text-2">{diff?.path ?? tab.title}</span>
        {change && <span className="flex items-center gap-1.5"><AgentGlyph id={change.agentId} size={15} />{agents.find((a) => a.id === change.agentId)?.name}, {new Date(change.createdAt).toLocaleString()}</span>}
        <span className="flex-1" />
        {change && (change.reverted ? <span>Undone</span> : <Button size="sm" variant="ghost" onClick={() => void revert(change)}><Undo2 size={13} />Undo this change</Button>)}
        {'copy' in source && <span>In the separate copy, compared with your project when it was made</span>}
        {(change ? change.kind !== 'deleted' && !change.inCopy : 'git' in source) && <Button size="sm" variant="ghost" onClick={() => useApp.getState().openFile(diff?.path ?? tab.title)}>Open file</Button>}
        <IconButton label={split ? 'Show inline' : 'Show side by side'} onClick={() => setSplit(!split)}>{split ? <Rows2 size={14} /> : <Columns2 size={14} />}</IconButton>
      </div>
      <div className="relative min-h-0 flex-1">
        <div ref={host} className={diff && !diff.binary ? 'absolute inset-0' : 'hidden'} />
        {diff?.binary && <Empty icon={null} title="This is not a text file, so there is nothing to compare here" />}
        {error && <Empty icon={null} title="These changes could not be loaded">{error}</Empty>}
      </div>
    </div>
  )
}
