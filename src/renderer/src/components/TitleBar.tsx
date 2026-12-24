import { Bell, ChevronsUpDown, Folder, FolderPlus, FolderOpen, GitBranch, PanelBottom, PanelLeft, PanelRight, Scan, Search } from 'lucide-react'
import { useState } from 'react'
import { api, errorText } from '@/lib/api'
import { runCommand } from '@/lib/commands'
import { ago, cn, isMac, mod } from '@/lib/utils'
import { selectActiveAgent, useActiveConversation, useApp } from '@/state/app'
import { useChat } from '@/state/chat'
import { AgentGlyph, Logo, StateDot } from './marks'
import { Button, Dialog, IconButton, Menu } from './ui'

export function NewProjectDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [name, setName] = useState('')
  const create = async (): Promise<void> => {
    try {
      const project = await api('projects:create', name)
      if (!project) return
      onClose()
      await useApp.getState().openProject(project.id)
    } catch (error) {
      useApp.getState().notify('error', errorText(error))
    }
  }
  return (
    <Dialog open={open} onClose={onClose} title="New project" description="Creates an empty folder. You choose where on the next step.">
      <form onSubmit={(e) => { e.preventDefault(); void create() }} className="flex gap-2">
        <input autoFocus className="field" placeholder="Folder name" aria-label="Folder name" value={name} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" variant="primary" disabled={!name.trim()}>Choose location</Button>
      </form>
    </Dialog>
  )
}

export function TitleBar() {
  const { project, projects, git, notices, unread, focusMode } = useApp()
  const layout = useApp((s) => s.settings.layout)
  const agentId = useApp(selectActiveAgent)
  const agent = useApp((s) => s.agents.find((a) => a.id === agentId))
  const conversation = useActiveConversation()
  const chat = useChat(conversation?.id ?? null)
  const waiting = useApp((s) => s.approvals.some((a) => a.conversationId === conversation?.id))
  const [creating, setCreating] = useState(false)
  const changed = new Set(git?.files.map((f) => f.path)).size

  return (
    <header className={cn('drag flex h-11 shrink-0 items-center gap-1 pr-2 pl-3', isMac ? 'pl-[84px]' : 'pr-[146px]')}>
      <Logo className="mr-1.5" />
      <Menu
        trigger={<button type="button" className="flex h-7 max-w-56 items-center gap-1.5 rounded-md px-2 font-semibold hover:bg-text/8"><span className="truncate">{project?.name ?? 'No project'}</span><ChevronsUpDown size={13} className="shrink-0 text-text-3" /></button>}
        items={[
          ...projects.slice(0, 8).map((p) => ({ label: p.name, hint: p.exists ? p.path : 'Folder not found', icon: <Folder size={14} />, checked: p.id === project?.id, disabled: !p.exists, onSelect: () => void useApp.getState().openProject(p.id) })),
          ...(projects.length ? ['separator' as const] : []),
          { label: 'Open folder…', icon: <FolderOpen size={14} />, onSelect: () => void useApp.getState().pickProject() },
          { label: 'New project…', icon: <FolderPlus size={14} />, onSelect: () => setCreating(true) }
        ]}
      />
      {git?.isRepo && (
        <button type="button" onClick={() => { useApp.setState({ sidebarView: 'git' }); useApp.getState().setLayout({ sidebar: true }) }} className="flex h-7 max-w-48 items-center gap-1.5 rounded-md px-2 text-text-2 hover:bg-text/8 hover:text-text" title="Open source control">
          <GitBranch size={13} className="shrink-0" /><span className="truncate">{git.branch}</span>
          {changed > 0 && <span className="rounded bg-text/10 px-1 text-2xs tabular-nums">{changed}<span className="sr-only"> changed files</span></span>}
        </button>
      )}

      <div className="flex min-w-0 flex-1 justify-center px-3">
        <button type="button" onClick={() => runCommand('palette')} className="flex h-7 w-full max-w-96 items-center gap-2 rounded-md border border-line bg-surface/60 px-2.5 text-text-3 hover:border-text-3/50 hover:text-text-2">
          <Search size={13} /><span className="flex-1 truncate text-left">Search files and commands</span><kbd className="font-sans text-2xs">{mod}K</kbd>
        </button>
      </div>

      <button type="button" onClick={() => useApp.getState().openPage('agents')} className="flex h-7 items-center gap-2 rounded-md px-2 text-text-2 hover:bg-text/8 hover:text-text">
        <AgentGlyph id={agentId} size={17} /><span className="max-w-32 truncate">{agent?.name ?? 'No agent'}</span>
        <StateDot state={!agent?.installed ? 'offline' : waiting ? 'waiting' : chat.runningSince ? 'working' : 'idle'} />
      </button>
      <Menu
        align="end" header={notices.length ? 'Notifications' : 'No notifications yet'}
        trigger={<button type="button" aria-label={`Notifications, ${unread} unread`} onPointerDown={() => useApp.setState({ unread: 0 })} className="relative grid size-7 place-items-center rounded-md text-text-3 hover:bg-text/8 hover:text-text"><Bell size={15} />{unread > 0 && <span className="absolute top-1 right-1 size-1.5 rounded-full bg-accent" />}</button>}
        items={notices.slice(0, 20).map((n) => ({ label: <span className="whitespace-normal">{n.text}</span>, hint: ago(n.time), onSelect: () => {} }))}
      />
      <IconButton label="Side panel" active={layout.sidebar && !focusMode} onClick={() => runCommand('toggle-sidebar')}><PanelLeft size={15} /></IconButton>
      <IconButton label="Bottom panel" active={layout.bottom && !focusMode} onClick={() => runCommand('toggle-bottom')}><PanelBottom size={15} /></IconButton>
      <IconButton label="Agent panel" active={layout.intel && !focusMode} onClick={() => runCommand('toggle-intel')}><PanelRight size={15} /></IconButton>
      <IconButton label="Focus mode" active={focusMode} onClick={() => runCommand('focus-mode')}><Scan size={15} /></IconButton>
      <NewProjectDialog open={creating} onClose={() => setCreating(false)} />
    </header>
  )
}
