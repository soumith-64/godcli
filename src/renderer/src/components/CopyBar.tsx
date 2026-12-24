import { ChevronRight, CopyPlus } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { CopyChange } from '@shared/types'
import { api, errorText } from '@/lib/api'
import { basename, cn, dirname } from '@/lib/utils'
import { useApp } from '@/state/app'
import { useChat } from '@/state/chat'
import { FileGlyph } from './marks'
import { Button, useConfirm } from './ui'

/** What a conversation's separate copy holds that the project does not, and the way to bring it over. */
export function CopyBar({ conversationId, open: startOpen = false }: { conversationId: string; open?: boolean }) {
  const [changes, setChanges] = useState<CopyChange[] | null>(null)
  const [open, setOpen] = useState(startOpen)
  const [busy, setBusy] = useState(false)
  const chat = useChat(conversationId)
  const confirm = useConfirm()
  const running = chat.runningSince !== null
  const load = useCallback(() => { api('copy:changes', conversationId).then(setChanges).catch((e: unknown) => useApp.getState().notify('error', errorText(e))) }, [conversationId])
  useEffect(() => { if (!running) load() }, [load, running, chat.changes])

  const apply = async (): Promise<void> => {
    const { notify } = useApp.getState()
    setBusy(true)
    try {
      let result = await api('copy:apply', conversationId, false)
      if (!result.ok) {
        const names = result.conflicts.slice(0, 6).join(', ') + (result.conflicts.length > 6 ? ` and ${result.conflicts.length - 6} more` : '')
        if (result.files === 0) {
          await confirm({ title: 'These files also changed in your project', body: `${names}. Nothing was applied, because that would overwrite your version. Open the differences here and bring over the parts you want.`, action: 'All right' })
          return
        }
        if (!(await confirm({ title: `${result.conflicts.length} ${result.conflicts.length === 1 ? 'file' : 'files'} also changed in your project`, body: `${names}. Your version of those stays as it is. Apply the other ${result.files}?`, action: 'Apply the others' }))) return
        result = await api('copy:apply', conversationId, true)
      }
      if (result.files) notify('success', `Applied ${result.files} ${result.files === 1 ? 'file' : 'files'} to your project. You can undo them in the conversation.`)
      load()
    } catch (error) {
      notify('error', errorText(error))
    } finally {
      setBusy(false)
    }
  }
  const count = changes?.length ?? 0
  return (
    <section aria-label="Separate copy" className="overflow-hidden rounded-lg border border-line bg-raised/80">
      <div className="flex min-h-9 items-center gap-2 pr-1.5 pl-3 text-text-2">
        <CopyPlus size={14} className="shrink-0 text-accent-text" />
        <button type="button" disabled={count === 0} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-1 text-left enabled:hover:text-text" onClick={() => setOpen(!open)}>
          <span className="truncate">{running ? 'Working in a separate copy' : count === 0 ? 'Separate copy, the same as your project' : `Separate copy, ${count} ${count === 1 ? 'file' : 'files'} to apply`}</span>{count > 0 && <ChevronRight size={12} className={cn('shrink-0 transition-transform', open && 'rotate-90')} />}
        </button>
        {count > 0 && <Button size="sm" variant="primary" disabled={busy || running} onClick={() => void apply()}>Apply to project</Button>}
      </div>
      {open && count > 0 && (
        <div className="max-h-48 overflow-y-auto border-t border-line py-1">
          {changes!.map((c) => (
            <button key={c.path} type="button" className="flex h-7 w-full items-center gap-2 px-3 text-left hover:bg-text/5" onClick={() => useApp.getState().open({ id: `copy:${conversationId}:${c.path}`, type: 'diff', title: basename(c.path), source: { copy: conversationId, path: c.path } })}>
              <FileGlyph path={c.path} /><span className="shrink-0">{basename(c.path)}</span><span className="min-w-0 flex-1 truncate text-xs text-text-3">{dirname(c.path)}</span>
              {c.kind !== 'modified' && <span className="text-xs text-text-3">{c.kind}</span>}
              <span className="font-mono text-xs text-ok tabular-nums">+{c.additions}</span>{c.deletions > 0 && <span className="font-mono text-xs text-danger tabular-nums">-{c.deletions}</span>}
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
