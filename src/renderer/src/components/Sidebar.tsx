import { ArrowDown, ArrowUp, Bookmark, Check, ChevronRight, CopyPlus, FilePlus, FolderPlus, GitBranch, Minus, MoreHorizontal, Plus, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { FileEntry, GitFile, SearchHit } from '@shared/types'
import { api, errorText } from '@/lib/api'
import { ago, basename, cn, dirname } from '@/lib/utils'
import { onFilesChanged, useApp } from '@/state/app'
import { useChats } from '@/state/chat'
import { AgentGlyph, FileGlyph, StateDot } from './marks'
import { Button, Dialog, Empty, IconButton, Menu, useConfirm } from './ui'

const notifyError = (error: unknown): void => useApp.getState().notify('error', errorText(error))

export function Sidebar() {
  const view = useApp((s) => s.sidebarView)
  const project = useApp((s) => s.project)
  if (!project) {
    return <Empty icon={null} title="No project open"><Button className="mt-3" onClick={() => void useApp.getState().pickProject()}>Open folder…</Button></Empty>
  }
  return { files: <FilesView key={project.id} projectId={project.id} />, search: <SearchView key={project.id} projectId={project.id} />, conversations: <ConversationsView />, git: <GitView projectId={project.id} /> }[view]
}

function Heading({ title, children }: { title: string; children?: React.ReactNode }) {
  return <div className="flex h-9 shrink-0 items-center gap-0.5 pr-1.5 pl-3"><h2 className="flex-1 truncate text-xs font-semibold text-text-2">{title}</h2>{children}</div>
}

// Files ------------------------------------------------------------------
type Prompt = { kind: 'file' | 'folder'; dir: string } | { kind: 'rename'; path: string }

function FilesView({ projectId }: { projectId: string }) {
  const [dirs, setDirs] = useState<Record<string, FileEntry[]>>({})
  const [open, setOpen] = useState<Set<string>>(() => new Set(['']))
  const [prompt, setPrompt] = useState<Prompt | null>(null)
  const openRef = useRef(open)
  openRef.current = open
  const active = useApp((s) => s.tabs.find((t) => t.id === s.activeTab))
  const git = useApp((s) => s.git)
  const allBookmarks = useApp((s) => s.settings.bookmarks)
  const bookmarks = allBookmarks.filter((b) => b.projectId === projectId).map((b) => b.path)
  const bookmark = (path: string): void => void useApp.getState().setSettings({ bookmarks: bookmarks.includes(path) ? allBookmarks.filter((b) => b.projectId !== projectId || b.path !== path) : [...allBookmarks, { projectId, path }] })
  const confirm = useConfirm()
  const status = new Map(git?.files.map((f) => [f.path, f.code]))

  const load = useCallback(async (dir: string) => {
    try {
      const entries = await api('files:list', projectId, dir)
      setDirs((d) => ({ ...d, [dir]: entries }))
    } catch {
      setDirs(({ [dir]: _gone, ...rest }) => rest)
    }
  }, [projectId])
  useEffect(() => { void load('') }, [load])
  useEffect(() => onFilesChanged((paths) => {
    for (const dir of new Set(paths.map(dirname))) if (openRef.current.has(dir)) void load(dir)
  }), [load])

  const toggle = (path: string): void => {
    const next = new Set(open)
    if (next.delete(path)) setOpen(next)
    else {
      setOpen(next.add(path))
      void load(path)
    }
  }
  const run = async (action: () => Promise<unknown>, dir: string): Promise<void> => {
    try {
      await action()
      await load(dir)
    } catch (error) {
      notifyError(error)
    }
  }
  const remove = async (e: FileEntry): Promise<void> => {
    if (!(await confirm({ title: `Move ${e.name} to the bin?`, body: e.isDir ? 'The folder and everything in it will go to the bin.' : 'You can restore it from the bin.', action: 'Move to bin', danger: true }))) return
    await run(() => api('files:trash', projectId, e.path), dirname(e.path))
  }
  const menu = (e: FileEntry) => [
    ...(e.isDir
      ? [{ label: 'New file…', onSelect: () => setPrompt({ kind: 'file', dir: e.path }) }, { label: 'New folder…', onSelect: () => setPrompt({ kind: 'folder', dir: e.path }) }]
      : [{ label: 'Ask an agent about this file', onSelect: () => void useApp.getState().newConversation(undefined, `@${e.path} `) }, { label: bookmarks.includes(e.path) ? 'Remove bookmark' : 'Bookmark', onSelect: () => bookmark(e.path) }]),
    'separator' as const,
    { label: 'Rename or move…', onSelect: () => setPrompt({ kind: 'rename', path: e.path }) },
    { label: 'Duplicate', onSelect: () => void run(() => api('files:duplicate', projectId, e.path), dirname(e.path)) },
    { label: 'Copy relative path', onSelect: () => void navigator.clipboard.writeText(e.path) },
    { label: 'Show in file manager', onSelect: () => void api('files:reveal', projectId, e.path).catch(notifyError) },
    'separator' as const,
    { label: 'Move to bin…', danger: true, onSelect: () => void remove(e) }
  ]

  const rows = (dir: string, depth: number): React.ReactNode =>
    dirs[dir]?.map((e) => {
      const code = status.get(e.path)
      const isOpen = open.has(e.path)
      return (
        <div key={e.path} role="treeitem" aria-expanded={e.isDir ? isOpen : undefined} aria-selected={active?.type === 'file' && active.path === e.path}>
          <div className="group relative flex items-center">
            <button
              type="button" style={{ paddingLeft: 8 + depth * 13 }} className={cn('row min-h-[26px] gap-1.5 pr-7', e.ignored && 'text-text-3')} data-active={active?.type === 'file' && active.path === e.path}
              onClick={() => (e.isDir ? toggle(e.path) : useApp.getState().openFile(e.path))}
              onKeyDown={(k) => { if (e.isDir && ((k.key === 'ArrowRight' && !isOpen) || (k.key === 'ArrowLeft' && isOpen))) toggle(e.path) }}
            >
              {e.isDir ? <ChevronRight size={13} className={cn('w-4 shrink-0 text-text-3 transition-transform', isOpen && 'rotate-90')} /> : <FileGlyph path={e.name} />}
              <span className={cn('truncate', code && (code === '?' || code === 'A' ? 'text-ok' : code === 'D' || code === 'U' ? 'text-danger' : 'text-warn'))}>{e.name}</span>
            </button>
            <span className="absolute right-0.5 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 has-[[data-state=open]]:opacity-100">
              <Menu align="end" items={menu(e)} trigger={<button type="button" aria-label={`Actions for ${e.name}`} className="grid size-6 place-items-center rounded text-text-3 hover:text-text"><MoreHorizontal size={14} /></button>} />
            </span>
          </div>
          {e.isDir && isOpen && <div role="group">{rows(e.path, depth + 1)}</div>}
        </div>
      )
    })
  return (
    <>
      <Heading title="Files">
        <IconButton label="New file" onClick={() => setPrompt({ kind: 'file', dir: '' })}><FilePlus size={14} /></IconButton>
        <IconButton label="New folder" onClick={() => setPrompt({ kind: 'folder', dir: '' })}><FolderPlus size={14} /></IconButton>
        <IconButton label="Refresh" onClick={() => { for (const d of open) void load(d) }}><RefreshCw size={13} /></IconButton>
      </Heading>
      {bookmarks.length > 0 && (
        <section aria-label="Bookmarks" className="mb-1 max-h-40 shrink-0 overflow-y-auto border-b border-line px-1.5 pb-1.5">
          {bookmarks.map((path) => (
            <div key={path} className="group relative">
              <button type="button" className="row min-h-[26px] gap-1.5 pr-7" title={path} data-active={active?.type === 'file' && active.path === path} onClick={() => useApp.getState().openFile(path)}><Bookmark size={13} className="w-4 shrink-0 text-accent-text" /><span className="truncate">{basename(path)}</span><span className="truncate text-xs text-text-3">{dirname(path)}</span></button>
              <span className="absolute top-0 right-0 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"><IconButton label={`Remove the bookmark for ${basename(path)}`} className="size-6" onClick={() => bookmark(path)}><Minus size={12} /></IconButton></span>
            </div>
          ))}
        </section>
      )}
      <div role="tree" aria-label="Project files" className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-3">
        {dirs['']?.length === 0 ? <p className="px-2 py-3 text-text-3">This folder is empty.</p> : rows('', 0)}
      </div>
      {prompt && <PathDialog prompt={prompt} onClose={() => setPrompt(null)} onSubmit={async (value) => {
        try {
          if (prompt.kind === 'rename') await api('files:rename', projectId, prompt.path, value)
          else await api('files:create', projectId, prompt.dir ? `${prompt.dir}/${value}` : value, prompt.kind === 'folder')
          setPrompt(null)
          if (prompt.kind !== 'rename' && prompt.dir) setOpen(new Set(open).add(prompt.dir))
          await Promise.all([...new Set([...open, prompt.kind === 'rename' ? dirname(value) : prompt.dir])].map(load))
          if (prompt.kind === 'file') useApp.getState().openFile(prompt.dir ? `${prompt.dir}/${value}` : value)
        } catch (error) {
          notifyError(error)
        }
      }} />}
    </>
  )
}
function PathDialog({ prompt, onClose, onSubmit }: { prompt: Prompt; onClose: () => void; onSubmit: (value: string) => void }) {
  const [value, setValue] = useState(prompt.kind === 'rename' ? prompt.path : '')
  const title = prompt.kind === 'rename' ? 'Rename or move' : prompt.kind === 'file' ? 'New file' : 'New folder'
  return (
    <Dialog open onClose={onClose} title={title} description={prompt.kind === 'rename' ? 'Paths are relative to the project.' : prompt.dir ? `In ${prompt.dir}` : 'In the project folder'}>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); onSubmit(value.trim()) }}>
        <input autoFocus aria-label={title} className="field font-mono" value={value} onChange={(e) => setValue(e.target.value)} />
        <Button type="submit" variant="primary" disabled={!value.trim()}>{prompt.kind === 'rename' ? 'Rename' : 'Create'}</Button>
      </form>
    </Dialog>
  )
}

// Search -----------------------------------------------------------------
function SearchView({ projectId }: { projectId: string }) {
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<SearchHit[] | null>(null)
  useEffect(() => {
    if (query.trim().length < 2) {
      setHits(null)
      return
    }
    let stale = false
    const timer = setTimeout(() => {
      api('files:search', projectId, query.trim()).then((h) => { if (!stale) setHits(h) }).catch(notifyError)
    }, 250)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [query, projectId])
  const groups = Map.groupBy(hits ?? [], (h) => h.path)
  return (
    <>
      <Heading title="Search in project" />
      <div className="px-2.5 pb-2"><input autoFocus aria-label="Search text" className="field" placeholder="Text to find" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-3">
        {hits && <p className="px-2 pb-1.5 text-xs text-text-3">{hits.length === 0 ? 'No matches' : `${hits.length}${hits.length >= 300 ? '+' : ''} matches in ${groups.size} files`}</p>}
        {[...groups].map(([path, list]) => (
          <div key={path} className="mb-1.5">
            <p className="flex items-center gap-1.5 px-2 py-0.5 text-text-2"><FileGlyph path={path} /><span className="truncate">{basename(path)}</span><span className="truncate text-xs text-text-3">{dirname(path)}</span></p>
            {list.map((h) => <button key={h.line} type="button" className="row min-h-6 pl-7 font-mono text-xs" onClick={() => useApp.getState().openFile(path, h.line)}><span className="truncate">{h.preview}</span></button>)}
          </div>
        ))}
      </div>
    </>
  )
}

// Conversations ----------------------------------------------------------
function ConversationsView() {
  const conversations = useApp((s) => s.conversations)
  const active = useApp((s) => s.activeTab)
  const approvals = useApp((s) => s.approvals)
  const chats = useChats((s) => s.chats)
  const confirm = useConfirm()
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null)
  return (
    <>
      <Heading title="Conversations"><IconButton label="New conversation" onClick={() => void useApp.getState().newConversation()}><Plus size={15} /></IconButton></Heading>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-3">
        {conversations.length === 0 && <p className="px-2 py-3 text-text-3">Conversations about this project will appear here.</p>}
        {conversations.map((c) => (
          <div key={c.id} className="group relative">
            <button type="button" className="row py-1.5 pr-8" data-active={active === `chat:${c.id}`} onClick={() => useApp.getState().openChat(c.id)}>
              <AgentGlyph id={c.agentId} size={20} />
              <span className="min-w-0 flex-1"><span className="block truncate">{c.title}</span><span className="flex items-center gap-1 text-2xs text-text-3">{ago(c.updatedAt)}{c.workspace && <><CopyPlus size={10} />separate copy</>}</span></span>
              {approvals.some((a) => a.conversationId === c.id) ? <StateDot state="waiting" /> : chats[c.id]?.runningSince ? <StateDot state="working" /> : null}
            </button>
            <span className="absolute top-2 right-1 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 has-[[data-state=open]]:opacity-100">
              <Menu align="end" trigger={<button type="button" aria-label={`Actions for ${c.title}`} className="grid size-6 place-items-center rounded text-text-3 hover:text-text"><MoreHorizontal size={14} /></button>} items={[
                { label: 'Rename…', onSelect: () => setRenaming({ id: c.id, title: c.title }) },
                { label: 'Delete…', danger: true, onSelect: async () => {
                  if (await confirm({ title: 'Delete this conversation?', body: `Its messages, activity and undo history are removed, with its copy in the project’s .neurodesk folder. Your other files stay as they are.${c.workspace ? ' Its separate copy is deleted too, with any changes you have not applied.' : ''}`, action: 'Delete', danger: true })) void useApp.getState().deleteConversation(c.id)
                } }
              ]} />
            </span>
          </div>
        ))}
      </div>
      {renaming && (
        <Dialog open onClose={() => setRenaming(null)} title="Rename conversation">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void useApp.getState().patchConversation(renaming.id, { title: renaming.title }); setRenaming(null) }}>
            <input autoFocus aria-label="Title" className="field" value={renaming.title} onChange={(e) => setRenaming({ ...renaming, title: e.target.value })} />
            <Button type="submit" variant="primary" disabled={!renaming.title.trim()}>Rename</Button>
          </form>
        </Dialog>
      )}
    </>
  )
}

// Git --------------------------------------------------------------------
function GitView({ projectId }: { projectId: string }) {
  const git = useApp((s) => s.git)
  const [message, setMessage] = useState('')
  const [branches, setBranches] = useState<string[]>([])
  const [creating, setCreating] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const confirm = useConfirm()
  const run = async (action: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true)
    try {
      await action()
      return true
    } catch (error) {
      notifyError(error)
      return false
    } finally {
      await useApp.getState().refreshGit()
      setBusy(false)
    }
  }
  if (!git) return <Heading title="Source control" />
  if (!git.available) return <><Heading title="Source control" /><Empty icon={null} title="Git is not installed">Install Git, then restart NeuroDesk AI.</Empty></>
  if (!git.isRepo) return <><Heading title="Source control" /><Empty icon={<GitBranch size={20} />} title="Not a Git repository"><Button className="mt-3" onClick={() => void run(() => api('git:init', projectId))}>Initialise repository</Button></Empty></>

  const staged = git.files.filter((f) => f.staged)
  const changes = git.files.filter((f) => !f.staged)
  const sync = async (action: 'fetch' | 'pull' | 'push'): Promise<void> => {
    if (action === 'push' && !(await confirm({ title: `Push ${git.branch}?`, body: `Sends your commits to ${git.upstream ?? 'origin'}, where other people may see them.`, action: 'Push' }))) return
    await run(async () => useApp.getState().notify('success', (await api('git:sync', projectId, action)).split('\n').at(-1)!))
  }
  const list = (title: string, files: GitFile[], isStaged: boolean) => files.length > 0 && (
    <section className="mb-2">
      <div className="flex items-center px-2 text-xs text-text-3">
        <h3 className="flex-1">{title}</h3>
        <IconButton label={isStaged ? 'Unstage all' : 'Stage all'} disabled={busy} onClick={() => void run(() => api('git:stage', projectId, files.map((f) => f.path), !isStaged))}>{isStaged ? <Minus size={13} /> : <Plus size={13} />}</IconButton>
      </div>
      {files.map((f) => (
        <div key={f.path} className="group relative">
          <button type="button" className="row min-h-[26px] pr-9" onClick={() => useApp.getState().open({ id: `git:${isStaged}:${f.path}`, type: 'diff', title: basename(f.path), source: { git: f.path, staged: isStaged } })}>
            <FileGlyph path={f.path} /><span className="shrink-0">{basename(f.path)}</span><span className="min-w-0 flex-1 truncate text-xs text-text-3">{dirname(f.path)}</span>
          </button>
          <span className={cn('pointer-events-none absolute top-1 right-2.5 font-mono text-xs group-hover:opacity-0', f.conflicted || f.code === 'D' ? 'text-danger' : f.code === '?' || f.code === 'A' ? 'text-ok' : 'text-warn')}>{f.code === '?' ? 'U' : f.conflicted ? '!' : f.code}</span>
          <span className="absolute top-0 right-0 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"><IconButton label={isStaged ? 'Unstage' : 'Stage'} disabled={busy} onClick={() => void run(() => api('git:stage', projectId, [f.path], !isStaged))}>{isStaged ? <Minus size={13} /> : <Plus size={13} />}</IconButton></span>
        </div>
      ))}
    </section>
  )
  return (
    <>
      <Heading title="Source control">
        <IconButton label="Fetch" disabled={busy} onClick={() => void sync('fetch')}><RefreshCw size={13} className={busy ? 'animate-spin' : ''} /></IconButton>
        <IconButton label={`Pull${git.behind ? ` ${git.behind} commits` : ''}`} disabled={busy} onClick={() => void sync('pull')}><ArrowDown size={14} /></IconButton>
        <IconButton label={`Push${git.ahead ? ` ${git.ahead} commits` : ''}`} disabled={busy} onClick={() => void sync('push')}><ArrowUp size={14} /></IconButton>
      </Heading>
      <div className="px-2.5 pb-3">
        <Menu
          trigger={<button type="button" onPointerDown={() => void api('git:branches', projectId).then(setBranches).catch(notifyError)} className="mb-2 flex h-7 w-full items-center gap-1.5 rounded-md px-1.5 text-text-2 hover:bg-text/6"><GitBranch size={13} /><span className="truncate">{git.branch}</span>{(git.ahead > 0 || git.behind > 0) && <span className="ml-auto text-xs text-text-3 tabular-nums">↑{git.ahead} ↓{git.behind}</span>}</button>}
          items={[{ label: 'New branch…', icon: <Plus size={14} />, onSelect: () => setCreating('') }, 'separator', ...branches.map((b) => ({ label: b, checked: b === git.branch, onSelect: () => void run(() => api('git:checkout', projectId, b, false)) }))]}
        />
        <textarea aria-label="Commit message" rows={2} className="field mb-2" placeholder="Describe this commit" value={message} onChange={(e) => setMessage(e.target.value)} />
        <Button variant="primary" className="w-full" disabled={busy || !message.trim() || staged.length === 0} onClick={async () => { if (await run(() => api('git:commit', projectId, message))) setMessage('') }}>
          <Check size={14} />{staged.length ? `Commit ${staged.length} ${staged.length === 1 ? 'file' : 'files'}` : 'Stage files to commit'}
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-3">
        {list('Staged', staged, true)}
        {list('Changes', changes, false)}
        {git.files.length === 0 && <p className="px-2 py-1 text-text-3">No changes since the last commit.</p>}
      </div>
      {creating !== null && (
        <Dialog open onClose={() => setCreating(null)} title="New branch" description={`Starts from ${git.branch}`}>
          <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (await run(() => api('git:checkout', projectId, creating.trim(), true))) setCreating(null) }}>
            <input autoFocus aria-label="Branch name" className="field font-mono" value={creating} onChange={(e) => setCreating(e.target.value)} />
            <Button type="submit" variant="primary" disabled={!creating.trim()}>Create</Button>
          </form>
        </Dialog>
      )}
    </>
  )
}
