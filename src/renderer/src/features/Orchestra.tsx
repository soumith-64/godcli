import { ArrowRight, Check, CircleAlert, FileText, MessageSquare, Pencil, Play, Plus, RotateCcw, Square, Trash2, Upload, X } from 'lucide-react'
import { motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { cast, RULE_SETS, TEAMS, withOwn } from '@shared/orchestra'
import type { OrchestraMember, OrchestraRun, OrchestraStep, OrchestraTeam, PermissionProfile, RuleSet } from '@shared/types'
import { Approval } from '@/components/Approval'
import { PERMISSIONS } from '@/components/Composer'
import { Markdown } from '@/components/Markdown'
import { AgentGlyph } from '@/components/marks'
import { useClock } from '@/components/Steps'
import { WatchWindow } from '@/components/WatchWindow'
import { Button, Dialog, Empty, IconButton, Page, Select, useConfirm } from '@/components/ui'
import { api, errorText } from '@/lib/api'
import { ago, cn, duration } from '@/lib/utils'
import { useApp } from '@/state/app'
import { useChat, useChats } from '@/state/chat'
import { useOrchestra } from '@/state/orchestra'

type View = 'play' | 'teams' | 'rules'
const VIEWS: [View, string][] = [['play', 'Play'], ['teams', 'Teams'], ['rules', 'Rules']]
const PARTS: Record<OrchestraMember['part'], string> = { lead: 'Plans the work', worker: 'Does the work', reviewer: 'Checks the result' }
const fail = (e: unknown): void => useApp.getState().notify('error', errorText(e))
const useTeams = (): OrchestraTeam[] => { const own = useApp((s) => s.settings.teams); return useMemo(() => withOwn(TEAMS, own), [own]) }
const useRules = (): RuleSet[] => { const own = useApp((s) => s.settings.ruleSets); return useMemo(() => withOwn(RULE_SETS, own), [own]) }

export default function Orchestra() {
  const project = useApp((s) => s.project)
  const [view, setView] = useState<View>('play')
  const projectId = project?.id
  useEffect(() => { if (projectId) void useOrchestra.getState().load(projectId) }, [projectId])
  if (!project) return <Empty icon={null} title="Open a project to let a team work on it" />
  return (
    <Page wide title="Orchestra" description="Several agents work on one task as a team. Each member has a job and rules of its own, and all of them share the project’s memory." actions={
      <div role="group" aria-label="View" className="flex rounded-lg border border-line p-0.5">{VIEWS.map(([id, label]) => <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)} className={cn('h-7 rounded-md px-3 text-text-2 hover:text-text', view === id && 'bg-primary/16 text-accent-text')}>{label}</button>)}</div>
    }>
      {view === 'play' ? <PlayView projectId={project.id} /> : view === 'teams' ? <Teams /> : <Rules />}
    </Page>
  )
}

// Play ---------------------------------------------------------------------
function PlayView({ projectId }: { projectId: string }) {
  const teams = useTeams()
  const agents = useApp((s) => s.agents)
  const runs = useOrchestra((s) => s.runs)
  const initial = useApp((s) => s.settings.defaultPermission)
  const [teamId, setTeamId] = useState(teams[0]!.id)
  const [task, setTask] = useState('')
  const [permission, setPermission] = useState<PermissionProfile>(initial === 'read-only' ? 'manual' : initial)
  const shown = useOrchestra((s) => s.shown)
  const setShown = (id: string | null): void => useOrchestra.setState({ shown: id })
  const [starting, setStarting] = useState(false)
  const going = runs.find((r) => r.status === 'running')
  const run = going ?? runs.find((r) => r.id === shown)
  const team = teams.find((t) => t.id === teamId) ?? teams[0]!
  const players = cast(team, agents)
  const distinct = new Set(players.filter((a) => a !== null).map((a) => a.id)).size

  const start = async (): Promise<void> => {
    setStarting(true)
    try {
      const made = await api('orchestra:start', projectId, team.id, task.trim(), permission)
      setShown(made.id)
      setTask('')
    } catch (e) {
      fail(e)
    } finally {
      setStarting(false)
    }
  }
  if (run) return <Performance run={run} onClose={going ? null : () => setShown(null)} />
  return (
    <>
      <div role="radiogroup" aria-label="Team" className="mb-5 grid gap-3 sm:grid-cols-3">
        {teams.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={t.id === team.id} onClick={() => setTeamId(t.id)} className={cn('flex flex-col rounded-xl border border-line bg-bg/35 p-4 text-left transition-colors hover:border-text-3/60', t.id === team.id && 'border-primary bg-primary/10')}>
            <span className="block font-semibold">{t.name}</span><span className="mt-1 block text-text-2">{t.description}</span><span className="mt-auto block pt-2 text-xs text-text-3">{t.members.length} {t.members.length === 1 ? 'member' : 'members'}</span>
          </button>
        ))}
      </div>
      <Stage team={team} agentIds={players.map((a) => a?.id ?? null)} />
      {players.includes(null)
        ? <p className="mt-3 flex items-center gap-2 text-warn"><CircleAlert size={14} />{players.every((a) => a === null) ? 'Connect an agent first.' : 'One of the chosen agents is not connected.'}<Button size="sm" onClick={() => useApp.getState().openPage('agents')}>Open Agents</Button></p>
        : distinct === 1 && team.members.length > 1 && <p className="mt-3 text-text-3">One agent is connected, so it plays every part in turn. Connect a second one to have the work checked by somebody else.</p>}
      <form className="mt-5" onSubmit={(e) => { e.preventDefault(); void start() }}>
        <textarea aria-label="Task for the team" rows={4} className="field text-base" placeholder="What should the team do?" value={task} onChange={(e) => setTask(e.target.value)} />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Select label="Permissions" value={permission} onChange={setPermission} options={(['manual', 'automatic', 'full'] as const).map((p) => ({ value: p, label: PERMISSIONS[p].label }))} />
          <p className="min-w-48 flex-1 text-xs text-text-3">{PERMISSIONS[permission].hint}. Each step is one or more requests to that member’s agent.</p>
          <Button type="submit" variant="primary" className="h-9 px-4" disabled={starting || !task.trim() || players.includes(null)}><Play size={14} />Start the team</Button>
        </div>
      </form>
      {runs.length > 0 && (
        <section className="mt-9">
          <h2 className="mb-1 font-semibold">Earlier</h2>
          {runs.map((r) => <button key={r.id} type="button" className="row -mx-2 h-8 w-[calc(100%+16px)]" onClick={() => setShown(r.id)}><Outcome run={r} /><span className="min-w-0 flex-1 truncate">{r.task}</span><span className="text-xs text-text-3">{r.team.name}, {ago(r.startedAt)}</span></button>)}
        </section>
      )}
    </>
  )
}
const Outcome = ({ run }: { run: OrchestraRun }) => <span role="img" aria-label={OUTCOMES[run.status]}>{run.status === 'done' ? <Check size={14} className="text-ok" /> : run.status === 'running' ? <Play size={14} className="text-accent-text" /> : run.status === 'failed' ? <CircleAlert size={14} className="text-danger" /> : <Square size={12} className="text-text-3" />}</span>
const OUTCOMES: Record<OrchestraRun['status'], string> = { running: 'At work', done: 'Finished', failed: 'Did not finish', stopped: 'Stopped' }

/** The members in a row. The ring moves to whoever is at work, and a tick marks those whose steps are done. */
function Stage({ team, agentIds, run, doing }: { team: OrchestraTeam; agentIds: (string | null)[]; run?: OrchestraRun; doing?: string }) {
  const agents = useApp((s) => s.agents)
  const current = run?.steps.find((s) => s.status === 'running')
  return (
    <ol aria-label="Team members" className="flex flex-wrap items-stretch gap-y-3">
      {team.members.map((m, i) => {
        const mine = run?.steps.filter((s) => s.memberId === m.id) ?? []
        const active = current?.memberId === m.id
        const done = mine.length > 0 && mine.every((s) => s.status === 'done')
        const agentId = (active || mine.length === 0 ? null : mine.findLast((s) => s.agentId)?.agentId) ?? agentIds[i] ?? null
        return (
          <li key={m.id} aria-current={active || undefined} className="flex min-w-44 flex-1 items-center">
            <div className={cn('relative h-full flex-1 rounded-xl border border-line bg-bg/45 p-4 transition-opacity', run?.status === 'running' && !active && !done && 'opacity-65')}>
              {active && <motion.span layoutId={`at-work-${run!.id}`} className="absolute -inset-px rounded-xl border-2 border-accent shadow-[0_0_28px_-6px_var(--accent)]" transition={{ type: 'spring', stiffness: 260, damping: 30 }} />}
              <div className="flex items-center gap-2.5">{agentId ? <AgentGlyph id={agentId} size={30} className={active ? 'animate-breathe' : ''} /> : <span className="grid size-[30px] place-items-center rounded-full border border-dashed border-text-3 text-text-3">?</span>}<div className="min-w-0"><p className="truncate font-semibold">{m.name}</p><p className="truncate text-xs text-text-3">{agentId ? (agents.find((a) => a.id === agentId)?.name ?? agentId) : 'No agent'}</p></div>{done && <Check size={16} className="ml-auto text-ok" aria-label="Done" />}</div>
              <p className={cn('mt-2.5 line-clamp-2 text-xs', active ? 'text-text' : 'text-text-2')}>{active ? (doing ?? current.title) : PARTS[m.part]}</p>
            </div>
            {i < team.members.length - 1 && <span aria-hidden className={cn('h-px w-5 shrink-0', done ? 'bg-ok' : 'bg-line')} />}
          </li>
        )
      })}
    </ol>
  )
}

function Performance({ run, onClose }: { run: OrchestraRun; onClose: (() => void) | null }) {
  const chat = useChat(run.conversationId)
  const all = useApp((s) => s.approvals)
  const conversation = useApp((s) => s.conversations.some((c) => c.id === run.conversationId))
  const now = useClock(run.status === 'running')
  useEffect(() => { void useChats.getState().load(run.conversationId) }, [run.conversationId])
  const approvals = all.filter((a) => a.conversationId === run.conversationId)
  const running = chat.events.findLast((e) => e.status === 'running' && e.kind !== 'prompt')
  const doing = run.status !== 'running' ? undefined : approvals.length > 0 ? 'Waiting for your approval' : (running?.title ?? chat.waiting ?? (chat.messages.at(-1)?.role === 'assistant' && chat.messages.at(-1)?.content ? 'Writing' : undefined))
  const notes = chat.events.filter((e) => e.kind === 'memory' && e.detail.notes)
  const last = chat.messages.findLast((m) => m.role === 'assistant' && m.content)
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="min-w-64 flex-1"><h2 className="line-clamp-3 text-base font-semibold">{run.task}</h2><p role="status" className="mt-0.5 text-text-2">{run.team.name}. {OUTCOMES[run.status]}, {duration((run.endedAt ?? now) - run.startedAt)}{notes.length > 0 && `, ${notes.length} exchanges with shared memory`}</p></div>
        {conversation && <Button onClick={() => useApp.getState().openChat(run.conversationId)}><MessageSquare size={14} />Open conversation</Button>}
        {run.status === 'running' && <><WatchWindow size="md" conversationId={run.conversationId} /><Button variant="danger" onClick={() => void api('orchestra:stop', run.id).catch(fail)}><Square size={13} />Stop</Button></>}
        {(run.status === 'failed' || run.status === 'stopped') && conversation && <Button variant="primary" onClick={() => void api('orchestra:resume', run.id, run.projectId).catch(fail)}><Play size={13} />Carry on</Button>}
        {onClose && <Button onClick={onClose}><Plus size={14} />New task</Button>}
      </div>
      <Stage team={run.team} agentIds={run.cast.map((c) => c.agentId)} run={run} {...(doing ? { doing } : {})} />
      {run.note && <p role="alert" className="mt-4 rounded-lg border border-danger/40 bg-danger/8 p-3">{run.note}</p>}
      {approvals.length > 0 && <div className="mt-4 space-y-2.5">{approvals.map((a) => <Approval key={a.id} request={a} />)}</div>}
      <ol aria-label="Steps" className="mt-5 divide-y divide-line rounded-xl border border-line bg-bg/35">
        {run.steps.map((s) => <StepRow key={s.id} step={s} run={run} now={now} />)}
      </ol>
      {run.status === 'done' && last && <section className="mt-6"><h2 className="mb-2 font-semibold">Last word</h2><Markdown text={last.content} /></section>}
    </>
  )
}
function StepRow({ step: s, run, now }: { step: OrchestraStep; run: OrchestraRun; now: number }) {
  const at = run.team.members.findIndex((m) => m.id === s.memberId)
  const icon: Record<OrchestraStep['status'], ReactNode> = { done: <Check size={14} className="text-ok" />, failed: <CircleAlert size={14} className="text-danger" />, running: <span className="size-2 animate-pulse rounded-full bg-accent" />, waiting: <span className="size-2 rounded-full border border-text-3" /> }
  return (
    <li className="flex items-center gap-3 px-3.5 py-2.5">
      <span role="img" aria-label={s.status} className="grid w-4 place-items-center">{icon[s.status]}</span>
      <AgentGlyph id={s.agentId ?? run.cast[at]!.agentId} size={18} />
      <span className="w-28 shrink-0 truncate text-text-2">{run.team.members[at]!.name}</span>
      <span className={cn('min-w-0 flex-1 truncate', s.status === 'waiting' && 'text-text-3')} title={s.instructions || s.title}>{s.title}</span>
      {s.startedAt && <span className="text-xs text-text-3 tabular-nums">{duration((s.endedAt ?? now) - s.startedAt)}</span>}
    </li>
  )
}

// Teams --------------------------------------------------------------------
const save = {
  teams: (next: OrchestraTeam[]): void => void useApp.getState().setSettings({ teams: next }),
  rules: (next: RuleSet[]): void => void useApp.getState().setSettings({ ruleSets: next })
}
const put = <T extends { id: string }>(list: T[], item: T): T[] => (list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item])
const newMember = (): OrchestraMember => ({ id: crypto.randomUUID(), name: '', part: 'worker', agentId: null, model: null, instructions: '', rules: [] })

/** Edit, and either go back to the ready-made version or delete one's own. */
function Actions({ name, ready, changed, onEdit, onRemove }: { name: string; ready: boolean; changed: boolean; onEdit: () => void; onRemove: () => void }) {
  const confirm = useConfirm()
  return (
    <span className="flex shrink-0">
      <IconButton label={`Edit ${name}`} onClick={onEdit}><Pencil size={13} /></IconButton>
      {ready ? changed && <IconButton label={`Undo your changes to ${name}`} onClick={async () => { if (await confirm({ title: `Go back to the ready-made ${name}?`, body: 'Your changes to it are removed.', action: 'Go back', danger: true })) onRemove() }}><RotateCcw size={13} /></IconButton>
        : <IconButton label={`Delete ${name}`} onClick={async () => { if (await confirm({ title: `Delete ${name}?`, body: 'This cannot be undone.', action: 'Delete', danger: true })) onRemove() }}><Trash2 size={13} /></IconButton>}
    </span>
  )
}

function Teams() {
  const teams = useTeams()
  const own = useApp((s) => s.settings.teams)
  const agents = useApp((s) => s.agents)
  const [editing, setEditing] = useState<OrchestraTeam | null>(null)
  if (editing) return <TeamForm team={editing} onClose={() => setEditing(null)} onSave={(t) => { save.teams(put(own, t)); setEditing(null) }} />
  return (
    <>
      <ul className="divide-y divide-line rounded-xl border border-line">
        {teams.map((t) => (
          <li key={t.id} className="flex items-center gap-4 py-3 pr-2 pl-4">
            <div className="min-w-0 flex-1"><p className="font-medium">{t.name}{TEAMS.some((r) => r.id === t.id) && <span className="ml-2 text-xs font-normal text-text-3">{own.some((o) => o.id === t.id) ? 'ready-made, changed by you' : 'ready-made'}</span>}</p><p className="truncate text-text-2">{t.members.map((m) => `${m.name}${m.agentId ? ` (${agents.find((a) => a.id === m.agentId)?.name ?? m.agentId})` : ''}`).join(', ')}</p></div>
            <Actions name={t.name} ready={TEAMS.some((r) => r.id === t.id)} changed={own.some((o) => o.id === t.id)} onEdit={() => setEditing(t)} onRemove={() => save.teams(own.filter((o) => o.id !== t.id))} />
          </li>
        ))}
      </ul>
      <Button className="mt-4" onClick={() => setEditing({ id: crypto.randomUUID(), name: '', description: '', rules: [], members: [{ ...newMember(), part: 'lead', name: 'Lead', instructions: TEAMS[0]!.members[0]!.instructions }, newMember()] })}><Plus size={14} />New team</Button>
    </>
  )
}

function RulePicker({ label, value, onChange }: { label: string; value: string[]; onChange: (next: string[]) => void }) {
  const rules = useRules()
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-xs text-text-3">{label}</span>
      {rules.map((r) => { const on = value.includes(r.id); return <button key={r.id} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== r.id) : [...value, r.id])} className={cn('h-6 rounded-full border border-line px-2.5 text-xs text-text-2 hover:text-text', on && 'border-primary bg-primary/16 text-accent-text')}>{r.name}</button> })}
    </div>
  )
}

function TeamForm({ team, onClose, onSave }: { team: OrchestraTeam; onClose: () => void; onSave: (t: OrchestraTeam) => void }) {
  const [draft, setDraft] = useState(team)
  const agents = useApp((s) => s.agents)
  const usable = agents.filter((a) => a.installed)
  const change = (id: string, patch: Partial<OrchestraMember>): void => setDraft({ ...draft, members: draft.members.map((m) => (m.id === id ? { ...m, ...patch } : m)) })
  const names = draft.members.map((m) => m.name.trim().toLowerCase())
  const problem = !draft.name.trim() ? 'Give the team a name.' : draft.members.some((m) => !m.name.trim() || !m.instructions.trim()) ? 'Every member needs a name and a job.' : names.some((n) => /[:\]]/.test(n)) ? 'A member’s name may not contain a colon.' : new Set(names).size < names.length ? 'Give each member a different name.' : !draft.members.some((m) => m.part === 'worker') ? 'At least one member has to do the work.' : draft.members.filter((m) => m.part === 'lead').length > 1 || draft.members.filter((m) => m.part === 'reviewer').length > 1 ? 'A team has one member who plans and one who checks, at most.' : null
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!problem) onSave({ ...draft, name: draft.name.trim(), description: draft.description.trim(), members: draft.members.map((m) => ({ ...m, name: m.name.trim(), instructions: m.instructions.trim() })) }) }}>
      <div className="grid gap-3 sm:grid-cols-[1fr_2fr]"><input autoFocus aria-label="Team name" className="field" placeholder="Team name" maxLength={60} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /><input aria-label="Description" className="field" placeholder="What this team is good for" maxLength={200} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></div>
      <RulePicker label="Rules for everyone" value={draft.rules} onChange={(rules) => setDraft({ ...draft, rules })} />
      <ul className="space-y-3">
        {draft.members.map((m, i) => {
          const agent = agents.find((a) => a.id === m.agentId)
          return (
            <li key={m.id} className="space-y-2.5 rounded-xl border border-line bg-bg/35 p-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <input aria-label={`Name of member ${i + 1}`} className="field w-44" placeholder="Name" maxLength={40} value={m.name} onChange={(e) => change(m.id, { name: e.target.value })} />
                <Select label={`Part of member ${i + 1}`} value={m.part} onChange={(part) => change(m.id, { part })} options={(Object.keys(PARTS) as OrchestraMember['part'][]).map((p) => ({ value: p, label: PARTS[p] }))} />
                <Select label={`Agent of member ${i + 1}`} value={m.agentId ?? 'any'} onChange={(v) => change(m.id, { agentId: v === 'any' ? null : v, model: null })} options={[{ value: 'any', label: 'Any connected agent' }, ...(m.agentId && !usable.some((a) => a.id === m.agentId) ? [{ value: m.agentId, label: `${agent?.name ?? m.agentId} (not set up)` }] : []), ...usable.map((a) => ({ value: a.id, label: a.name }))]} />
                {agent && agent.models.length > 0 && <Select label={`Model of member ${i + 1}`} value={m.model ?? 'default'} onChange={(v) => change(m.id, { model: v === 'default' ? null : v })} options={[{ value: 'default', label: 'Usual model' }, ...agent.models.map((x) => ({ value: x.id, label: x.name }))]} />}
                <span className="flex-1" /><IconButton label={`Remove member ${i + 1}`} disabled={draft.members.length === 1} onClick={() => setDraft({ ...draft, members: draft.members.filter((x) => x.id !== m.id) })}><X size={14} /></IconButton>
              </div>
              <textarea aria-label={`Job of member ${i + 1}`} rows={2} className="field" placeholder="What is this member’s job, and how should it work?" value={m.instructions} onChange={(e) => change(m.id, { instructions: e.target.value })} />
              {m.part !== 'lead' && <RulePicker label="Rules only for this member" value={m.rules} onChange={(rules) => change(m.id, { rules })} />}
            </li>
          )
        })}
      </ul>
      <div className="flex items-center gap-2"><Button disabled={draft.members.length >= 8} onClick={() => setDraft({ ...draft, members: [...draft.members, newMember()] })}><Plus size={14} />Add member</Button><p role="status" className="flex-1 text-right text-text-3">{problem}</p><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={problem !== null}>Save team</Button></div>
    </form>
  )
}

// Rules --------------------------------------------------------------------
function Rules() {
  const rules = useRules()
  const own = useApp((s) => s.settings.ruleSets)
  const [editing, setEditing] = useState<RuleSet | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const add = async (files: File[]): Promise<void> => {
    const made: RuleSet[] = []
    for (const f of files) {
      const text = (await f.text()).trim()
      if (!text || text.length > 20_000) {
        useApp.getState().notify('warn', `${f.name} is ${text ? 'longer than 20,000 characters' : 'empty'}, so it was not added.`)
        continue
      }
      made.push({ id: crypto.randomUUID(), name: (/^#\s+(.+)$/m.exec(text)?.[1] ?? f.name.replace(/\.\w+$/, '')).trim().slice(0, 60), text })
    }
    if (made.length === 0) return
    save.rules([...useApp.getState().settings.ruleSets, ...made])
    useApp.getState().notify('success', made.length === 1 ? `Added ${made[0]!.name}. Choose it for a team under Teams.` : `Added ${made.length} rule files.`)
  }
  return (
    <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void add([...e.dataTransfer.files].filter((f) => /\.(md|markdown|txt)$/i.test(f.name))) }}>
      <p className="mb-4 max-w-[62ch] text-text-2">Rules are Markdown files that a member gets with its step. Use the ready-made ones, change them, or add your own .md files.</p>
      <ul className="divide-y divide-line rounded-xl border border-line">
        {rules.map((r) => (
          <li key={r.id} className="py-1.5 pr-2 pl-2">
            <div className="flex items-center gap-2">
              <button type="button" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)} className="flex min-h-9 min-w-0 flex-1 items-center gap-2.5 px-2 text-left"><FileText size={15} className="shrink-0 text-text-3" /><span className="truncate font-medium">{r.name}</span>{RULE_SETS.some((x) => x.id === r.id) && <span className="text-xs text-text-3">{own.some((o) => o.id === r.id) ? 'ready-made, changed by you' : 'ready-made'}</span>}</button>
              <Actions name={r.name} ready={RULE_SETS.some((x) => x.id === r.id)} changed={own.some((o) => o.id === r.id)} onEdit={() => setEditing(r)} onRemove={() => save.rules(own.filter((o) => o.id !== r.id))} />
            </div>
            {open === r.id && <div className="px-9 pt-1 pb-3"><Markdown text={r.text} /></div>}
          </li>
        ))}
      </ul>
      <div className="mt-4 flex gap-2"><Button onClick={() => setEditing({ id: crypto.randomUUID(), name: '', text: '' })}><Plus size={14} />Write rules</Button><Button onClick={() => picker.current!.click()}><Upload size={14} />Add .md files</Button><input ref={picker} type="file" multiple accept=".md,.markdown,.txt" aria-label="Rule files" className="hidden" onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = '' }} /></div>
      {editing && (
        <Dialog open wide onClose={() => setEditing(null)} title={rules.some((r) => r.id === editing.id) ? `Edit ${editing.name}` : 'Write rules'} description="Short rules work best: every member that uses them reads them with each step.">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.rules(put(own, { ...editing, name: editing.name.trim(), text: editing.text.trim() })); setEditing(null) }}>
            <input autoFocus aria-label="Name" className="field" placeholder="Name" maxLength={60} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            <textarea aria-label="Rules" rows={12} maxLength={20_000} className="field font-mono text-xs leading-5" placeholder={'- Use TypeScript\n- Explain each change in one line'} value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} />
            <div className="flex justify-end gap-2"><Button onClick={() => setEditing(null)}>Cancel</Button><Button type="submit" variant="primary" disabled={!editing.name.trim() || !editing.text.trim()}>Save rules<ArrowRight size={14} /></Button></div>
          </form>
        </Dialog>
      )}
    </div>
  )
}
