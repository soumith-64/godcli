import * as monaco from 'monaco-editor'
import EditorWorker from 'monaco-editor/editor/editor.worker?worker'
import CssWorker from 'monaco-editor/language/css/css.worker?worker'
import HtmlWorker from 'monaco-editor/language/html/html.worker?worker'
import JsonWorker from 'monaco-editor/language/json/json.worker?worker'
import TsWorker from 'monaco-editor/language/typescript/ts.worker?worker'
import { mix } from '@shared/themes'
import { useApp } from '@/state/app'

self.MonacoEnvironment = {
  getWorker(_id, label) {
    if (label === 'json') return new JsonWorker()
    if (label === 'css' || label === 'scss' || label === 'less') return new CssWorker()
    if (label === 'html' || label === 'handlebars' || label === 'razor') return new HtmlWorker()
    if (label === 'typescript' || label === 'javascript') return new TsWorker()
    return new EditorWorker()
  }
}

// Files are opened one at a time, so imports cannot be resolved here. Report syntax errors only.
for (const defaults of [monaco.typescript.typescriptDefaults, monaco.typescript.javascriptDefaults]) {
  defaults.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: false, noSuggestionDiagnostics: true })
  defaults.setCompilerOptions({ jsx: monaco.typescript.JsxEmit.Preserve, target: monaco.typescript.ScriptTarget.ESNext, allowNonTsExtensions: true, experimentalDecorators: true })
}

export const uriFor = (path: string): monaco.Uri => monaco.Uri.from({ scheme: 'project', path: `/${path}` })

monaco.editor.onDidChangeMarkers(() => {
  const problems = monaco.editor.getModelMarkers({}).filter((m) => m.resource.scheme === 'project' && m.severity >= monaco.MarkerSeverity.Warning)
  useApp.setState({ problems: problems.map((m) => ({ path: m.resource.path.slice(1), line: m.startLineNumber, message: m.message, severity: m.severity === monaco.MarkerSeverity.Error ? 'error' : 'warning' })) })
})

export function applyMonacoTheme(t: Record<string, string>, mode: 'dark' | 'light'): void {
  const dark = mode === 'dark'
  const c = (hex: string): string => hex.slice(1)
  monaco.editor.defineTheme('neurosense', {
    base: dark ? 'vs-dark' : 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: c(t['text-3']!), fontStyle: 'italic' }, { token: 'keyword', foreground: c(t['accent-text']!) }, { token: 'tag', foreground: c(t['accent-text']!) },
      { token: 'string', foreground: dark ? 'a5d6a0' : '2f6f3a' }, { token: 'number', foreground: dark ? 'e8c07d' : '8a5a00' }, { token: 'type', foreground: dark ? '9cc9e8' : '1f5f8b' },
      { token: 'attribute.name', foreground: dark ? 'e8c07d' : '8a5a00' }, { token: 'delimiter', foreground: c(t['text-2']!) }
    ],
    colors: {
      'editor.background': t.surface!, 'editor.foreground': t.text!, 'editorGutter.background': t.surface!, 'editorLineNumber.foreground': mix(t.surface!, t.text!, 0.3), 'editorLineNumber.activeForeground': t['text-2']!,
      'editor.selectionBackground': `${t.primary}55`, 'editor.lineHighlightBackground': mix(t.surface!, t.text!, 0.04), 'editor.lineHighlightBorder': '#00000000', 'editorCursor.foreground': t.accent!,
      'editorWidget.background': t.raised!, 'editorWidget.border': t.line!, 'input.background': t.surface!, 'focusBorder': t.accent!, 'list.activeSelectionBackground': `${t.primary}44`,
      'minimap.background': t.surface!, 'scrollbarSlider.background': `${t.text}22`, 'scrollbarSlider.hoverBackground': `${t.primary}88`, 'diffEditor.insertedTextBackground': `${t.ok}2e`, 'diffEditor.removedTextBackground': `${t.danger}2e`,
      'diffEditor.insertedLineBackground': `${t.ok}14`, 'diffEditor.removedLineBackground': `${t.danger}14`
    }
  })
  monaco.editor.setTheme('neurosense')
}
export { monaco }
