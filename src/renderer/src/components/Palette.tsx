import { Command as K } from 'cmdk'
import { useMemo, useState } from 'react'
import { COMMANDS } from '@/lib/commands'
import { ago, basename, dirname, fuzzy, mod } from '@/lib/utils'
import { useApp } from '@/state/app'
import { AgentGlyph, FileGlyph } from './marks'

const ITEM = 'flex h-8 items-center gap-2.5 rounded-md px-2.5 text-sm text-text-2 data-[selected=true]:bg-primary/18 data-[selected=true]:text-text'
const GROUP = '[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-text-3'

export function Palette() {
  const mode = useApp((s) => s.palette)
  return mode ? <Open mode={mode} /> : null
}
function Open({ mode }: { mode: 'commands' | 'files' }) {
  const files = useApp((s) => s.files)
  const conversations = useApp((s) => s.conversations)
  const [query, setQuery] = useState('')
  const close = (): void => useApp.setState({ palette: null })
  const act = (fn: () => void) => () => {
    close()
    fn()
  }
  const q = query.trim().toLowerCase()
  const foundFiles = useMemo(() => (q || mode === 'files' ? fuzzy(q, files, mode === 'files' ? 40 : 12) : []), [q, files, mode])
  const commands = mode === 'files' ? [] : COMMANDS.filter((c) => c.title.toLowerCase().includes(q))
  const chats = mode === 'files' ? [] : conversations.filter((c) => c.title.toLowerCase().includes(q)).slice(0, 6)
  return (
    <K.Dialog open onOpenChange={(o) => !o && close()} shouldFilter={false} label="Search files and commands" overlayClassName="fixed inset-0 z-50 bg-black/40" contentClassName="animate-pop fixed top-[11vh] left-1/2 z-50 w-[min(620px,92vw)] -translate-x-1/2 overflow-hidden rounded-xl border border-line bg-surface shadow-2xl">
      <K.Input value={query} onValueChange={setQuery} placeholder={mode === 'files' ? 'Go to a file' : 'Search files, conversations and commands'} className="bare h-12 w-full border-b border-line bg-transparent px-4 text-[15px]" />
      <K.List className="max-h-[52vh] overflow-y-auto p-1.5">
        <K.Empty className="px-3 py-8 text-center text-text-3">Nothing matches “{query}”</K.Empty>
        {foundFiles.length > 0 && (
          <K.Group heading="Files" className={GROUP}>
            {foundFiles.map((f) => <K.Item key={f} value={`f:${f}`} onSelect={act(() => useApp.getState().openFile(f))} className={ITEM}><FileGlyph path={f} /><span className="shrink-0">{basename(f)}</span><span className="truncate text-xs text-text-3">{dirname(f)}</span></K.Item>)}
          </K.Group>
        )}
        {chats.length > 0 && (
          <K.Group heading="Conversations" className={GROUP}>
            {chats.map((c) => <K.Item key={c.id} value={`c:${c.id}`} onSelect={act(() => useApp.getState().openChat(c.id))} className={ITEM}><AgentGlyph id={c.agentId} size={16} /><span className="flex-1 truncate">{c.title}</span><span className="text-xs text-text-3">{ago(c.updatedAt)}</span></K.Item>)}
          </K.Group>
        )}
        {commands.length > 0 && (
          <K.Group heading="Commands" className={GROUP}>
            {commands.map((c) => <K.Item key={c.id} value={`x:${c.id}`} onSelect={act(c.run)} className={ITEM}><span className="flex-1 truncate">{c.title}</span>{c.keys && <kbd className="font-sans text-xs text-text-3">{mod}{c.keys}</kbd>}</K.Item>)}
          </K.Group>
        )}
      </K.List>
    </K.Dialog>
  )
}
