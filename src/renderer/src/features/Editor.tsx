import { useEffect, useRef } from 'react'
import { api } from '@/lib/api'
import { closing, saveActive } from '@/lib/commands'
import { useTokens } from '@/lib/theme'
import { useApp } from '@/state/app'
import { useDocs } from '@/state/docs'
import { Button, Empty, Menu } from '@/components/ui'
import { FileGlyph } from '@/components/marks'
import { applyMonacoTheme, monaco, uriFor } from './monaco'

/** Scroll position and cursor for each open file, kept while its tab is in the background. */
const viewStates = new Map<string, monaco.editor.ICodeEditorViewState | null>()

const ASKS: [string, (ref: string) => string][] = [
  ['Explain this', (r) => `Explain what this code does.\n\n${r}`], ['Find problems', (r) => `Review this code for bugs and risky behaviour. Suggest changes, but do not edit yet.\n\n${r}`],
  ['Improve it', (r) => `Improve this code without changing what it does.\n\n${r}`], ['Write tests', (r) => `Write tests for this code, following the project's existing test style.\n\n${r}`]
]

export default function Editor({ path }: { path: string }) {
  const project = useApp((s) => s.project)!
  const s = useApp((state) => state.settings)
  const doc = useDocs((state) => state.docs[path])
  const reveal = useDocs((state) => state.reveal)
  const tokens = useTokens()
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const isText = doc?.kind === 'text'

  useEffect(() => { void useDocs.getState().load(project.id, path) }, [project.id, path])
  useEffect(() => applyMonacoTheme(tokens, s.colorMode), [tokens, s.colorMode])

  useEffect(() => {
    if (!isText || !host.current) return
    const uri = uriFor(path)
    const model = monaco.editor.getModel(uri) ?? monaco.editor.createModel(useDocs.getState().docs[path]!.value, undefined, uri)
    const instance = monaco.editor.create(host.current, {
      model, theme: 'neurosense', automaticLayout: true, fontFamily: "'JetBrains Mono Variable', monospace", fontLigatures: false, smoothScrolling: true, padding: { top: 10 },
      scrollBeyondLastLine: false, bracketPairColorization: { enabled: false }, renderLineHighlight: 'line', fixedOverflowWidgets: true, stickyScroll: { enabled: false }
    })
    editor.current = instance
    const state = viewStates.get(path)
    if (state) instance.restoreViewState(state)
    const change = model.onDidChangeContent(() => useDocs.getState().edit(path, model.getValue()))
    instance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => void saveActive())
    instance.focus()
    return () => {
      viewStates.set(path, instance.saveViewState())
      change.dispose()
      instance.dispose()
      editor.current = null
      // Closed files give their model back; files in background tabs keep undo history.
      setTimeout(() => {
        if (useDocs.getState().docs[path]) return
        monaco.editor.getModel(uri)?.dispose()
        viewStates.delete(path)
      }, 0)
    }
  }, [path, isText])

  useEffect(() => {
    editor.current?.updateOptions({ fontSize: s.editorFontSize, lineHeight: Math.round(s.editorFontSize * 1.6), minimap: { enabled: s.editorMinimap }, wordWrap: s.editorWordWrap ? 'on' : 'off' })
  }, [s.editorFontSize, s.editorMinimap, s.editorWordWrap, isText, path])

  // Bring in changes that came from disk rather than from typing.
  useEffect(() => {
    const model = editor.current?.getModel()
    if (!model || doc?.value === undefined || model.getValue() === doc.value) return
    model.pushEditOperations([], [{ range: model.getFullModelRange(), text: doc.value }], () => null)
  }, [doc?.value])

  useEffect(() => {
    if (reveal?.path !== path || !editor.current) return
    editor.current.revealLineInCenter(reveal.line)
    editor.current.setPosition({ lineNumber: reveal.line, column: 1 })
    useDocs.setState({ reveal: null })
  }, [reveal, path, isText])

  useEffect(() => {
    if (!s.editorAutosave || !doc || doc.value === doc.saved || doc.conflict) return
    const timer = setTimeout(() => void useDocs.getState().save(path), 1000)
    return () => clearTimeout(timer)
  }, [s.editorAutosave, doc, path])

  const ask = (make: (ref: string) => string): void => {
    const model = editor.current?.getModel()
    const sel = editor.current?.getSelection()
    if (!model) return
    const whole = !sel || sel.isEmpty()
    const ref = whole ? `@${path}` : `@${path} lines ${sel.startLineNumber} to ${sel.endLineNumber}:\n\`\`\`${model.getLanguageId()}\n${model.getValueInRange(sel)}\n\`\`\``
    void useApp.getState().newConversation(undefined, make(ref))
  }
  const useDisk = async (): Promise<void> => {
    useDocs.getState().close(path)
    await useDocs.getState().load(project.id, path)
    const fresh = useDocs.getState().docs[path]
    if (fresh?.kind === 'text') editor.current?.getModel()?.setValue(fresh.value)
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-line pr-2 pl-3 text-xs text-text-3">
        <FileGlyph path={path} /><span className="selectable min-w-0 flex-1 truncate">{path}</span>
        {isText && <Menu align="end" trigger={<Button size="sm" variant="ghost">Ask an agent</Button>} items={ASKS.map(([label, make]) => ({ label, onSelect: () => ask(make) }))} header="About the selection, or the whole file" />}
      </div>
      {doc?.conflict && (
        <div role="alert" className="flex items-center gap-3 border-b border-warn/30 bg-warn/10 px-3 py-2">
          <span className="flex-1">This file changed on disk while you were editing it.</span>
          <Button size="sm" onClick={() => void useDisk()}>Use the version on disk</Button>
          <Button size="sm" onClick={() => void useDocs.getState().save(path, true)}>Keep mine</Button>
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        {isText && <div ref={host} className="absolute inset-0" />}
        {doc?.kind === 'image' && <div className="grid h-full place-items-center overflow-auto p-6"><img src={doc.dataUrl} alt={path} className="max-h-full max-w-full object-contain" /></div>}
        {(doc?.kind === 'binary' || doc?.kind === 'too-large') && <Empty icon={null} title={doc.kind === 'binary' ? 'This is not a text file' : 'This file is too large to edit here'}><Button className="mt-3" onClick={() => void api('files:reveal', project.id, path)}>Show in file manager</Button></Empty>}
        {doc?.kind === 'error' && <Empty icon={null} title="This file could not be opened">{doc.error}<br /><Button className="mt-3" onClick={() => closing.request(`file:${path}`)}>Close tab</Button></Empty>}
      </div>
    </div>
  )
}
