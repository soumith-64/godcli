import { ArrowRight, Brain, Folder, FolderOpen, FolderPlus, Plus, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, errorText } from '@/lib/api'
import { ago } from '@/lib/utils'
import { useApp } from '@/state/app'
import { NewProjectDialog } from '@/components/TitleBar'
import { AgentGlyph, Logo, missingText, StateDot } from '@/components/marks'
import { useMemoryFlow } from '@/components/MemoryFlow'
import { Button, useConfirm } from '@/components/ui'

/** Shown while nothing is set up: the shortest ways in. */
const STARTERS = ['gemini-api', 'claude', 'codex', 'ollama']

function SharedMemory({ projectId }: { projectId: string }) {
  const [count, setCount] = useState<number | null>(null)
  const { exchanges } = useMemoryFlow(projectId)
  const agents = useApp((s) => s.agents)
  useEffect(() => { void api('memory:list', projectId, '', false).then((all) => setCount(all.length)).catch(() => {}) }, [projectId])
  if (count === null) return null
  const name = (id: string | null): string => agents.find((a) => a.id === id)?.name ?? 'you'
  const last = exchanges[0]
  return (
    <button type="button" onClick={() => useApp.getState().openPage('memory')} className="group mt-6 flex w-full items-center gap-3.5 rounded-xl border border-primary/35 bg-primary/8 px-4 py-3 text-left hover:bg-primary/14">
      <Brain size={22} className="shrink-0 text-accent-text" />
      <span className="min-w-0 flex-1"><span className="block font-semibold">Shared memory: {count === 0 ? 'ready' : `${count} ${count === 1 ? 'note' : 'notes'} every agent knows`}</span><span className="block truncate text-text-2">{last ? `Last passed on: ${name(last.to)} used “${last.note.title}”, from ${name(last.note.from)}` : 'What one agent learns here, the next one knows without being told.'}</span></span>
      <ArrowRight size={15} className="shrink-0 text-text-3 transition-transform group-hover:translate-x-0.5" />
    </button>
  )
}

export default function Home() {
  const { project, projects, conversations, agents, git, settings } = useApp()
  const [creating, setCreating] = useState(false)
  const [draft, setDraft] = useState('')
  const confirm = useConfirm()
  const { pickProject, openProject, openChat, openPage, newConversation, continueChat, notify } = useApp.getState()
  const others = projects.filter((p) => p.id !== project?.id)
  const installed = agents.filter((a) => a.installed)
  const agent = agents.find((a) => a.id === settings.defaultAgent)

  const forget = async (id: string, name: string): Promise<void> => {
    if (!(await confirm({ title: `Remove ${name} from NeuroDesk?`, body: 'Its conversations, tasks and undo history are deleted from this computer. The project folder is not touched, so its shared memory stays there.', action: 'Remove', danger: true }))) return
    try {
      await api('projects:remove', id)
      useApp.setState({ projects: await api('projects:list') })
    } catch (e) {
      notify('error', errorText(e))
    }
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[780px] px-8 pt-[11vh] pb-12">
        <Logo size={38} />
        <h1 className="mt-4 text-[26px] leading-8 font-semibold tracking-[-0.02em]">{project ? project.name : 'NeuroDesk AI'}</h1>
        <p className="selectable mt-1.5 text-base text-text-2">{project ? project.path : 'Your agents. Your memory. Your machine.'}{project && git?.isRepo ? `, on ${git.branch}` : ''}</p>

        {project ? (
          <form className="composer mt-6 flex items-center bg-raised/90 pr-2" onSubmit={(e) => { e.preventDefault(); void continueChat(draft.trim() ? { text: draft.trim() } : {}) }}>
            <span className="pl-3.5"><AgentGlyph id={settings.defaultAgent} size={20} /></span>
            <input className="bare h-12 flex-1 bg-transparent px-3 text-base" aria-label="Start a conversation" placeholder={`Start something with ${agent?.name ?? 'an agent'}`} value={draft} onChange={(e) => setDraft(e.target.value)} />
            <Button type="submit" variant="primary">Start<ArrowRight size={14} /></Button>
          </form>
        ) : (
          <div className="mt-6 flex gap-2"><Button variant="primary" className="h-9 px-4" onClick={() => void pickProject()}><FolderOpen size={15} />Open folder…</Button><Button className="h-9 px-4" onClick={() => setCreating(true)}><FolderPlus size={15} />New project…</Button></div>
        )}

        {project && <SharedMemory projectId={project.id} />}
        <div className="mt-8 grid gap-10 sm:grid-cols-[1fr_250px]">
          <div className="min-w-0 space-y-8">
            {project && (
              <section>
                <div className="mb-1 flex items-center"><h2 className="flex-1 font-semibold">Recent conversations</h2><Button size="sm" variant="ghost" onClick={() => void newConversation()}><Plus size={13} />New</Button></div>
                {conversations.length === 0 && <p className="text-text-3">None yet.</p>}
                {conversations.slice(0, 6).map((c) => <button key={c.id} type="button" className="row -mx-2 h-8 w-[calc(100%+16px)]" onClick={() => openChat(c.id)}><AgentGlyph id={c.agentId} size={17} /><span className="flex-1 truncate">{c.title}</span><span className="text-xs text-text-3">{ago(c.updatedAt)}</span></button>)}
              </section>
            )}
            {others.length > 0 && (
              <section>
                <h2 className="mb-1 font-semibold">{project ? 'Other projects' : 'Recent projects'}</h2>
                {others.slice(0, 8).map((p) => (
                  <div key={p.id} className="group relative -mx-2">
                    <button type="button" disabled={!p.exists} className="row h-8 pr-9 disabled:opacity-50" onClick={() => void openProject(p.id)}><Folder size={15} className="shrink-0 text-text-3" /><span className="shrink-0">{p.name}</span><span className="min-w-0 flex-1 truncate text-xs text-text-3">{p.exists ? p.path : 'Folder not found'}</span></button>
                    <button type="button" aria-label={`Remove ${p.name}`} onClick={() => void forget(p.id, p.name)} className="absolute top-1 right-1.5 grid size-6 place-items-center rounded text-text-3 opacity-0 group-hover:opacity-100 hover:text-text focus-visible:opacity-100"><X size={13} /></button>
                  </div>
                ))}
              </section>
            )}
          </div>
          <section>
            <div className="mb-1 flex items-center"><h2 className="flex-1 font-semibold">Agents</h2><Button size="sm" variant="ghost" onClick={() => openPage('agents')}>Manage</Button></div>
            {(installed.length ? installed : agents.filter((a) => STARTERS.includes(a.id))).map((a) => (
              <button key={a.id} type="button" className="row -mx-2 h-8 w-[calc(100%+16px)]" onClick={() => (a.installed ? void continueChat({ agentId: a.id }) : openPage('agents'))}>
                <AgentGlyph id={a.id} size={17} className={a.installed ? '' : 'opacity-40 grayscale'} /><span className="flex-1 truncate">{a.name}</span>
                <span className="text-xs text-text-3">{a.installed ? (a.auth === 'signed-out' ? 'Signed out' : a.auth === 'signed-in' ? 'Ready' : 'Installed') : missingText(a)}</span><StateDot state={!a.installed ? 'offline' : a.auth === 'signed-out' ? 'waiting' : 'idle'} />
              </button>
            ))}
            {agents.length > 0 && installed.length === 0 && <p className="mt-2 text-text-2">You can start without paying. The Agents page lists every free way in.</p>}
          </section>
        </div>
      </div>
      <NewProjectDialog open={creating} onClose={() => setCreating(false)} />
    </div>
  )
}
