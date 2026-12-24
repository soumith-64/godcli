import hljs from 'highlight.js/lib/common'
import { Check, Copy } from 'lucide-react'
import { memo, useMemo, useState, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { api } from '@/lib/api'
import { useApp } from '@/state/app'

function CodeBlock({ code, language }: { code: string; language: string | undefined }) {
  const [copied, setCopied] = useState(false)
  // highlight.js escapes its input, so its output is safe to insert.
  const html = useMemo(() => (language && hljs.getLanguage(language) && code.length < 60_000 ? hljs.highlight(code, { language }).value : null), [code, language])
  return (
    <div className="group relative my-3 overflow-hidden rounded-lg border border-line bg-bg/55">
      <div className="absolute top-1.5 right-1.5 flex items-center gap-2 text-xs text-text-3">
        <span className="opacity-0 transition-opacity group-hover:opacity-100">{language}</span>
        <button type="button" aria-label="Copy code" className="grid size-6 place-items-center rounded bg-raised opacity-0 transition-opacity group-hover:opacity-100 hover:text-text focus-visible:opacity-100" onClick={() => void navigator.clipboard.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) })}>{copied ? <Check size={13} /> : <Copy size={13} />}</button>
      </div>
      <pre className="selectable overflow-x-auto p-3 font-mono text-[12.5px] leading-5">{html ? <code dangerouslySetInnerHTML={{ __html: html }} /> : <code>{code}</code>}</pre>
    </div>
  )
}
const textOf = (node: ReactNode): string => (typeof node === 'string' ? node : Array.isArray(node) ? node.map(textOf).join('') : '')

const components: Components = {
  pre: ({ children }) => {
    const child = children as { props?: { className?: string; children?: ReactNode } }
    return <CodeBlock code={textOf(child.props?.children).replace(/\n$/, '')} language={/language-([\w+-]+)/.exec(child.props?.className ?? '')?.[1]} />
  },
  a: ({ href = '', children }) => (
    <a href={href} onClick={(e) => {
      e.preventDefault()
      if (href.startsWith('https://')) void api('app:openExternal', href)
      else {
        // Agents often link to project files, sometimes with a line number.
        const [path = '', line] = decodeURIComponent(href).replace(/^\.\//, '').split(/[:#]L?/)
        if (useApp.getState().files.includes(path)) useApp.getState().openFile(path, Number(line) || undefined)
      }
    }}>{children}</a>
  ),
  // Remote images would reveal that a message was read, so only their description is shown.
  img: ({ alt }) => <span className="text-text-3">[Image: {alt || 'no description'}]</span>
}
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return <div className="prose-chat selectable"><ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>{text}</ReactMarkdown></div>
})
