import { Archive, ArchiveRestore, Clock, Download, EyeOff, FileClock, FileText, Pencil, Pin, Plus, Share2, Trash2, Upload } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { MEMORY_CATEGORIES, MEMORY_FILE, MEMORY_FOLDER, MEMORY_LABELS, type Memory as Item, type MemoryCategory, type MemoryPatch } from '@shared/types'
import { api, errorText } from '@/lib/api'
import { ago, cn } from '@/lib/utils'
import { onFilesChanged, useApp } from '@/state/app'
import { MemoryFlow } from '@/components/MemoryFlow'
import { Button, Dialog, Empty, IconButton, Menu, Page, Select, Switch, useConfirm } from '@/components/ui'

const fail = (e: unknown): void => useApp.getState().notify('error', errorText(e))

export default function Memory() {
  const project = useApp((s) => s.project)
  const agents = useApp((s) => s.agents)
  const settings = useApp((s) => s.settings)
  const [items, setItems] = useState<Item[] | null>(null)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<MemoryCategory | null>(null)
  const [archived, setArchived] = useState(false)
  const [editing, setEditing] = useState<Item | 'new' | null>(null)
  const confirm = useConfirm()
  const projectId = project?.id
  const load = useCallback(() => { if (projectId) api('memory:list', projectId, query, archived).then(setItems).catch(fail) }, [projectId, query, archived])
  useEffect(() => {
    const timer = setTimeout(load, query ? 150 : 0)
    return () => clearTimeout(timer)
  }, [load, query])
  // An agent or an editor may change the file at any time.
  useEffect(() => onFilesChanged((paths) => { if (paths.some((p) => p.startsWith(`${MEMORY_FOLDER}/`))) load() }), [load])
  if (!project) return <Empty icon={null} title="Open a project to see its memory" />

  const patch = (m: Item, p: MemoryPatch): void => void api('memory:update', project.id, m.id, p).then(load).catch(fail)
  const counts = Map.groupBy(items ?? [], (m) => m.category)
  const shown = (items ?? []).filter((m) => (!category || m.category === category) && (!archived || m.archived))
  return (
    <Page title="Shared memory" description={`What one agent learns about ${project.name}, every agent knows. The notes are text files in the project folder, and each agent gets the ones it needs by itself.`} actions={<>
      <Menu align="end" trigger={<button type="button" aria-label="Import" className="grid size-8 place-items-center rounded-md text-text-3 hover:bg-text/8 hover:text-text"><Upload size={15} /></button>} items={[
        { label: 'From the project’s instruction files', hint: 'AGENTS.md, CLAUDE.md, GEMINI.md and similar', icon: <FileText size={14} />, onSelect: () => void api('memory:importInstructions', project.id).then(({ files, added, updated }) => {
          useApp.getState().notify(files.length ? 'success' : 'info', files.length === 0 ? 'This project has no instruction files.' : added + updated === 0 ? `Memory already matches ${files.join(' and ')}.` : `Read ${files.join(' and ')}: ${added} added, ${updated} updated.`)
          load()
        }).catch(fail) },
        { label: 'From a memory export…', icon: <Upload size={14} />, onSelect: () => void api('memory:import', project.id).then((n) => { if (n) useApp.getState().notify('success', `Imported ${n} memories.`); load() }).catch(fail) }
      ]} />
      <IconButton label="Export" className="size-8" onClick={() => void api('memory:export', project.id).then((ok) => { if (ok) useApp.getState().notify('success', 'Memories exported.') }).catch(fail)}><Download size={15} /></IconButton>
      <Button variant="primary" onClick={() => setEditing('new')}><Plus size={14} />Add memory</Button>
    </>}>
      <MemoryFlow projectId={project.id} count={(items ?? []).filter((m) => !m.archived).length} />
      <section className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-2 border-y border-line py-3">
        <label className="flex items-center gap-2"><Switch label="Remember everything automatically" checked={settings.automaticMemory} onChange={(v) => void useApp.getState().setSettings({ automaticMemory: v })} />Remember everything automatically</label>
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-text-2">Share with
          {agents.filter((a) => a.installed).map((a) => {
            const on = !settings.memoryBlockedAgents.includes(a.id)
            return <label key={a.id} className="flex items-center gap-1.5"><input type="checkbox" className="accent-primary" checked={on} onChange={() => void useApp.getState().setSettings({ memoryBlockedAgents: on ? [...settings.memoryBlockedAgents, a.id] : settings.memoryBlockedAgents.filter((x) => x !== a.id) })} />{a.name}</label>
          })}
        </span>
      </section>
      <p className="mb-4 flex flex-wrap items-center gap-x-1 text-text-2">
        <Button size="sm" variant="ghost" onClick={() => void api('files:read', project.id, MEMORY_FILE).then(() => useApp.getState().openFile(MEMORY_FILE)).catch(() => useApp.getState().notify('info', 'The file is made with the first memory.'))}><FileText size={13} />Open {MEMORY_FILE}</Button>
        <Button size="sm" variant="ghost" onClick={() => void api('files:reveal', project.id, `${MEMORY_FOLDER}/history`).catch(fail)}><FileClock size={13} />Show past conversations</Button>
        <span className="text-xs text-text-3">Git ignores this folder.</span>
      </p>
      <div className="mb-3 flex gap-2">
        <input aria-label="Search memories" className="field" placeholder="Search memories" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Button aria-pressed={archived} className={archived ? 'border-primary text-accent-text' : ''} onClick={() => setArchived(!archived)}><Archive size={14} />Archived</Button>
      </div>
      {counts.size > 1 && <div className="mb-3 flex flex-wrap gap-1">{[null, ...MEMORY_CATEGORIES.filter((c) => counts.has(c))].map((c) => <button key={c ?? 'all'} type="button" aria-pressed={c === category} onClick={() => setCategory(c)} className={cn('h-6 rounded-md px-2 text-xs text-text-2 hover:bg-text/8', c === category && 'bg-primary/16 text-accent-text')}>{c ? MEMORY_LABELS[c] : 'All'} <span className="tabular-nums opacity-70">{c ? counts.get(c)!.length : items!.length}</span></button>)}</div>}
      {items && shown.length === 0 && <Empty icon={null} title={query ? 'No memories match' : archived ? 'Nothing is archived' : 'No memories yet'}>{!query && !archived && 'Add decisions and conventions agents should follow. Completed work, and what you say should always hold, is noted here by itself.'}</Empty>}
      <ul className="divide-y divide-line">
        {shown.map((m) => (
          <li key={m.id} className={cn('group flex gap-3 py-3', (m.outdated || !m.shared) && 'text-text-3')}>
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-baseline gap-x-2"><span className={cn('font-medium', m.outdated && 'line-through')}>{m.title}</span>{m.pinned && <Pin size={11} className="self-center text-accent-text" aria-label="Pinned" />}<span className="text-xs text-text-3">{MEMORY_LABELS[m.category]}, {m.source === 'automatic' ? `recorded from ${agents.find((a) => a.id === m.agentId)?.name ?? 'an agent'}` : m.source === 'import' ? 'imported' : 'written by you'}, {ago(m.updatedAt)}{m.outdated && ', outdated'}{!m.shared && ', not shared'}</span></p>
              <p className="selectable mt-1 line-clamp-4 [overflow-wrap:anywhere] whitespace-pre-wrap text-text-2 group-hover:line-clamp-none">{m.content}</p>
            </div>
            <div className="flex shrink-0 items-start opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
              <IconButton label={m.pinned ? 'Unpin' : 'Always share first'} active={m.pinned} onClick={() => patch(m, { pinned: !m.pinned })}><Pin size={13} /></IconButton>
              <IconButton label="Edit" onClick={() => setEditing(m)}><Pencil size={13} /></IconButton>
              <IconButton label={m.shared ? 'Keep from agents, outside the project' : 'Share with agents'} onClick={() => patch(m, { shared: !m.shared })}>{m.shared ? <EyeOff size={13} /> : <Share2 size={13} />}</IconButton>
              <IconButton label={m.outdated ? 'Mark as current' : 'Mark as outdated'} active={m.outdated} onClick={() => patch(m, { outdated: !m.outdated })}><Clock size={13} /></IconButton>
              <IconButton label={m.archived ? 'Restore' : 'Archive'} onClick={() => patch(m, { archived: !m.archived })}>{m.archived ? <ArchiveRestore size={13} /> : <Archive size={13} />}</IconButton>
              <IconButton label="Delete" onClick={async () => { if (await confirm({ title: 'Delete this memory?', body: `“${m.title}” will be removed for good. Archive it instead to keep a copy.`, action: 'Delete', danger: true })) api('memory:delete', project.id, m.id).then(load).catch(fail) }}><Trash2 size={13} /></IconButton>
            </div>
          </li>
        ))}
      </ul>
      {editing && <Edit item={editing === 'new' ? null : editing} projectId={project.id} onClose={() => setEditing(null)} onSaved={load} />}
    </Page>
  )
}

function Edit({ item, projectId, onClose, onSaved }: { item: Item | null; projectId: string; onClose: () => void; onSaved: () => void }) {
  const [category, setCategory] = useState<MemoryCategory>(item?.category ?? 'conventions')
  const [title, setTitle] = useState(item?.title ?? '')
  const [content, setContent] = useState(item?.content ?? '')
  const [similar, setSimilar] = useState<Item[]>([])
  useEffect(() => {
    const timer = setTimeout(() => void api('memory:similar', projectId, { title, content }).then((found) => setSimilar(found.filter((m) => m.id !== item?.id))).catch(() => {}), 400)
    return () => clearTimeout(timer)
  }, [projectId, title, content, item?.id])
  const save = async (): Promise<void> => {
    try {
      const input = { category, title, content }
      await (item ? api('memory:update', projectId, item.id, input) : api('memory:create', projectId, input))
      onSaved()
      onClose()
    } catch (e) {
      fail(e)
    }
  }
  return (
    <Dialog open onClose={onClose} title={item ? 'Edit memory' : 'Add memory'} description="Passwords and keys are removed automatically before saving.">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <Select label="Category" className="w-full max-w-none" value={category} onChange={setCategory} options={MEMORY_CATEGORIES.map((c) => ({ value: c, label: MEMORY_LABELS[c] }))} />
        <input autoFocus aria-label="Title" className="field" placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <textarea aria-label="Content" rows={7} className="field" placeholder="What should every agent know?" value={content} onChange={(e) => setContent(e.target.value)} />
        {similar.length > 0 && <p role="status" className="rounded-md border border-warn/35 bg-warn/8 px-3 py-2 text-text-2">This is much like {similar.map((m) => `“${m.title}”`).join(' and ')}. Editing that one keeps agents from reading it twice.</p>}
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={!title.trim() || !content.trim()}>Save memory</Button></div>
      </form>
    </Dialog>
  )
}
