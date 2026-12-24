import { Bot, Columns3, List, MoreHorizontal, Plus } from 'lucide-react'
import { useCallback, useEffect, useState, type DragEvent } from 'react'
import { TASK_LABELS, TASK_STATUSES, type Task, type TaskStatus } from '@shared/types'
import { api, errorText } from '@/lib/api'
import { ago, cn } from '@/lib/utils'
import { useApp } from '@/state/app'
import { AgentGlyph } from '@/components/marks'
import { Button, Dialog, Empty, IconButton, Menu, Page, Select, useConfirm } from '@/components/ui'

const fail = (e: unknown): void => useApp.getState().notify('error', errorText(e))
const PRIORITY = { low: 'Low', normal: 'Normal', high: 'High' }

export default function Tasks() {
  const project = useApp((s) => s.project)
  const [tasks, setTasks] = useState<Task[] | null>(null)
  const [board, setBoard] = useState(() => localStorage.getItem('tasks:view') !== 'list')
  const [title, setTitle] = useState('')
  const [editing, setEditing] = useState<Task | null>(null)
  const confirm = useConfirm()
  const projectId = project?.id
  const load = useCallback(() => { if (projectId) api('tasks:list', projectId).then(setTasks).catch(fail) }, [projectId])
  useEffect(load, [load])
  if (!project || !projectId) return <Empty icon={null} title="Open a project to see its tasks" />

  const update = (id: string, patch: Partial<Task>): void => {
    setTasks((all) => all!.map((t) => (t.id === id ? { ...t, ...patch } : t)))
    void api('tasks:update', id, patch).then(load).catch((e: unknown) => { fail(e); load() })
  }
  const assign = async (t: Task): Promise<void> => {
    const c = await useApp.getState().newConversation(t.agentId ?? undefined, `${t.title}${t.description ? `\n\n${t.description}` : ''}`)
    if (c) update(t.id, { status: 'in-progress', conversationId: c.id, agentId: c.agentId })
  }
  const card = (t: Task) => (
    <div key={t.id} draggable={board} onDragStart={(e) => e.dataTransfer.setData('text/task', t.id)} className={cn('group flex items-start gap-2', board ? 'rounded-lg border border-line bg-raised/80 p-2.5' : 'border-b border-line py-2')}>
      {t.priority !== 'normal' && <span aria-label={`${PRIORITY[t.priority]} priority`} className={cn('mt-1.5 size-1.5 shrink-0 rounded-full', t.priority === 'high' ? 'bg-danger' : 'bg-text-3')} />}
      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setEditing(t)}>
        <span className={cn('block [overflow-wrap:anywhere]', (t.status === 'completed' || t.status === 'cancelled') && 'text-text-3 line-through')}>{t.title}</span>
        {t.description && <span className="line-clamp-2 text-xs text-text-3">{t.description}</span>}
        <span className="mt-0.5 block text-2xs text-text-3">{t.completedAt ? `Finished ${ago(t.completedAt)}` : ago(t.createdAt)}</span>
      </button>
      {!board && <span className="text-xs text-text-3">{TASK_LABELS[t.status]}</span>}
      {t.conversationId ? <button type="button" aria-label="Open its conversation" onClick={() => useApp.getState().openChat(t.conversationId!)}><AgentGlyph id={t.agentId ?? ''} size={18} /></button> : <IconButton label="Start with an agent" className="-my-1" onClick={() => void assign(t)}><Bot size={14} /></IconButton>}
      <Menu align="end" trigger={<button type="button" aria-label={`Actions for ${t.title}`} className="-mr-1 grid size-5 place-items-center text-text-3 hover:text-text"><MoreHorizontal size={14} /></button>} items={[
        ...TASK_STATUSES.map((s) => ({ label: TASK_LABELS[s], checked: s === t.status, onSelect: () => update(t.id, { status: s }) })), 'separator',
        { label: 'Delete…', danger: true, onSelect: async () => { if (await confirm({ title: 'Delete this task?', body: `“${t.title}” will be removed. Its conversation is kept.`, action: 'Delete', danger: true })) api('tasks:delete', t.id).then(load).catch(fail) } }
      ]} />
    </div>
  )
  const columns = TASK_STATUSES.filter((s) => ['todo', 'in-progress', 'completed'].includes(s) || tasks?.some((t) => t.status === s))
  const drop = (s: TaskStatus) => (e: DragEvent) => { const id = e.dataTransfer.getData('text/task'); if (id) update(id, { status: s }) }
  return (
    <Page wide title="Tasks" description={`Work to do in ${project.name}.`} actions={<><IconButton label="Board" active={board} className="size-8" onClick={() => { setBoard(true); localStorage.setItem('tasks:view', 'board') }}><Columns3 size={15} /></IconButton><IconButton label="List" active={!board} className="size-8" onClick={() => { setBoard(false); localStorage.setItem('tasks:view', 'list') }}><List size={15} /></IconButton></>}>
      <form className="mb-5 flex max-w-xl gap-2" onSubmit={(e) => { e.preventDefault(); void api('tasks:create', projectId, { title, description: '', priority: 'normal' }).then(() => { setTitle(''); load() }).catch(fail) }}>
        <input aria-label="New task" className="field" placeholder="Add a task" value={title} onChange={(e) => setTitle(e.target.value)} /><Button type="submit" disabled={!title.trim()}><Plus size={14} />Add</Button>
      </form>
      {tasks && (board
        ? <div className="flex gap-3 overflow-x-auto pb-3">{columns.map((s) => <section key={s} aria-label={TASK_LABELS[s]} onDragOver={(e) => e.preventDefault()} onDrop={drop(s)} className="flex min-h-56 min-w-52 flex-1 flex-col gap-2 rounded-lg bg-text/[0.035] p-2"><h2 className="px-1 text-xs font-semibold text-text-2">{TASK_LABELS[s]} <span className="font-normal text-text-3 tabular-nums">{tasks.filter((t) => t.status === s).length}</span></h2>{tasks.filter((t) => t.status === s).map(card)}</section>)}</div>
        : tasks.length === 0 ? <Empty icon={null} title="No tasks yet" /> : tasks.map(card))}
      {editing && <Edit task={editing} onClose={() => setEditing(null)} onSave={(patch) => { update(editing.id, patch); setEditing(null) }} />}
    </Page>
  )
}
function Edit({ task, onClose, onSave }: { task: Task; onClose: () => void; onSave: (p: Partial<Task>) => void }) {
  const [title, setTitle] = useState(task.title)
  const [description, setDescription] = useState(task.description)
  const [priority, setPriority] = useState(task.priority)
  return (
    <Dialog open onClose={onClose} title="Edit task">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); onSave({ title: title.trim(), description, priority }) }}>
        <input autoFocus aria-label="Title" className="field" value={title} onChange={(e) => setTitle(e.target.value)} />
        <textarea aria-label="Description" rows={6} className="field" placeholder="Details the agent should know" value={description} onChange={(e) => setDescription(e.target.value)} />
        <div className="flex items-center gap-2"><Select label="Priority" value={priority} onChange={setPriority} options={[{ value: 'low', label: 'Low priority' }, { value: 'normal', label: 'Normal priority' }, { value: 'high', label: 'High priority' }]} /><span className="flex-1" /><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={!title.trim()}>Save</Button></div>
      </form>
    </Dialog>
  )
}
