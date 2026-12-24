import { randomUUID } from 'node:crypto'
import { cast, MAX_STEPS, readPlan, RULE_SETS, TEAMS, wantsFix, withOwn } from '@shared/orchestra'
import type { OrchestraMember, OrchestraRun, OrchestraStep, PermissionProfile, Role } from '@shared/types'
import type { Store } from '../db/store'
import { log } from '../services/logger'
import type { AgentManager, Push } from './manager'
import { titleFrom } from './manager'

const NEEDS_AGENT = 'Connect an agent on the Agents page first.'

/**
 * Lets a team work on one task. A lead writes the plan, members carry out its steps one after another, and a reviewer
 * looks at the result. Everything happens in one conversation, so approvals, undo, memory and handovers work as always.
 */
export class Orchestra {
  private readonly active = new Map<string, { run: OrchestraRun; stopped: boolean }>()

  constructor(private readonly store: Store, private readonly agents: AgentManager, private readonly push: Push) {}

  /** A run that was going when the app closed can be carried on, but it is not going any more. */
  runs(projectId: string): OrchestraRun[] {
    return this.store.runs(projectId).map((run) => (run.status !== 'running' ? run : (this.active.get(run.id)?.run ?? interrupted(run))))
  }

  start(projectId: string, teamId: string, task: string, permission: PermissionProfile): OrchestraRun {
    if ([...this.active.values()].some((a) => a.run.projectId === projectId)) throw new Error('A team is already at work in this project')
    const settings = this.store.settings()
    const team = withOwn(TEAMS, settings.teams).find((t) => t.id === teamId)
    if (!team) throw new Error('That team no longer exists')
    const agents = cast(team, this.agents.list())
    const missing = agents.findIndex((a) => a === null)
    if (missing >= 0) {
      const wanted = team.members[missing]!
      throw new Error(wanted.agentId ? `The agent chosen for ${wanted.name} is not connected. Choose another, or connect it on the Agents page.` : NEEDS_AGENT)
    }
    if (!team.members.some((m) => m.part === 'worker')) throw new Error('The team needs at least one member who does the work')
    const first = Math.max(0, team.members.findIndex((m) => m.part === 'lead'))
    const { id } = this.store.createConversation(projectId, agents[first]!.id, permission)
    const conversation = this.store.updateConversation(id, { title: `${team.name}: ${titleFrom(task)}`.slice(0, 200) })
    this.push('conversation:upsert', conversation)
    const lead = team.members.find((m) => m.part === 'lead')
    const workers = team.members.filter((m) => m.part === 'worker')
    const run: OrchestraRun = {
      id: randomUUID(), projectId, conversationId: id, task, team, status: 'running', note: null, startedAt: Date.now(), endedAt: null,
      cast: agents.map((a, i) => ({ agentId: a!.id, model: team.members[i]!.model })),
      steps: lead ? [step(lead, 'plan', 'Plan the work', '')] : workers.slice(0, MAX_STEPS).map((m) => step(m, 'work', titleFrom(task), 'Do your part of the task.'))
    }
    void this.play(run)
    return run
  }
  resume(runId: string, projectId: string): void {
    const run = this.runs(projectId).find((r) => r.id === runId)
    if (!run || run.status === 'running' || run.status === 'done') return
    if ([...this.active.values()].some((a) => a.run.projectId === projectId)) throw new Error('A team is already at work in this project')
    for (const s of run.steps) if (s.status !== 'done') Object.assign(s, { status: 'waiting', startedAt: null, endedAt: null })
    // An agent may have been disconnected since.
    const now = cast(run.team, this.agents.list())
    run.cast = run.cast.map((c, i) => (now[i] && now[i].id !== c.agentId && !this.agents.list().find((a) => a.id === c.agentId)?.connected ? { agentId: now[i].id, model: null } : c))
    Object.assign(run, { status: 'running', note: null, endedAt: null })
    void this.play(run)
  }
  async stop(runId: string): Promise<void> {
    const active = this.active.get(runId)
    if (!active) return
    active.stopped = true
    await this.agents.interrupt(active.run.conversationId)
  }

  private async play(run: OrchestraRun): Promise<void> {
    const active = { run, stopped: false }
    this.active.set(run.id, active)
    const save = (): void => {
      this.store.saveRun(run)
      this.push('orchestra:run', structuredClone(run))
    }
    const end = (status: OrchestraRun['status'], note: string | null = null): void => {
      Object.assign(run, { status, note, endedAt: Date.now() })
    }
    try {
      save()
      for (;;) {
        const current = run.steps.find((s) => s.status !== 'done')
        if (!current) {
          const added = this.after(run, '')
          if (!added) break
          continue
        }
        Object.assign(current, { status: 'running', startedAt: Date.now() })
        save()
        const { status, answer, error } = await this.perform(run, current)
        const agentId = this.store.conversation(run.conversationId).agentId
        Object.assign(current, { status: status === 'complete' ? 'done' : 'failed', endedAt: Date.now(), agentId })
        if (active.stopped || status === 'cancelled') return end('stopped')
        if (status === 'error') return end('failed', error)
        this.after(run, answer, current)
        save()
      }
      end('done')
    } catch (error) {
      // The conversation may have been deleted, or a message of the person's own was still being answered.
      log.error('orchestra', error)
      for (const s of run.steps) if (s.status === 'running') Object.assign(s, { status: 'failed', endedAt: Date.now() })
      end(active.stopped ? 'stopped' : 'failed', (error as Error).message)
    } finally {
      this.active.delete(run.id)
      try {
        save()
      } catch (error) {
        log.error('orchestra', error)
      }
    }
  }

  /** Adds what follows from a finished step. Returns whether anything was added. */
  private after(run: OrchestraRun, answer: string, done?: OrchestraStep): boolean {
    const { members } = run.team
    const workers = members.filter((m) => m.part === 'worker')
    if (done?.kind === 'plan') {
      const plan = readPlan(answer, members)
      // A plan nobody can read costs nothing more: the first worker gets the whole task.
      const steps = plan.length ? plan : [{ memberId: workers[0]!.id, title: titleFrom(run.task), instructions: 'Do the whole task.' }]
      run.steps.push(...steps.map((s) => step(members.find((m) => m.id === s.memberId)!, 'work', s.title, s.instructions)))
      return true
    }
    const reviewer = members.find((m) => m.part === 'reviewer')
    if (!done && reviewer && !run.steps.some((s) => s.kind === 'review')) {
      run.steps.push(step(reviewer, 'review', 'Review the result', ''))
      return true
    }
    if (done?.kind === 'review' && wantsFix(answer)) {
      const last = run.steps.findLast((s) => s.kind === 'work')!
      run.steps.push(step(members.find((m) => m.id === last.memberId)!, 'fix', 'Fix what the review found', ''))
      return true
    }
    return false
  }

  private async perform(run: OrchestraRun, current: OrchestraStep): ReturnType<AgentManager['send']> {
    const at = run.team.members.findIndex((m) => m.id === current.memberId)
    const member = run.team.members[at]!
    const { agentId, model } = run.cast[at]!
    const now = this.store.conversation(run.conversationId)
    if (now.agentId !== agentId) this.agents.switchAgent(run.conversationId, agentId, this.agents.handover(run.conversationId).text)
    if (this.store.conversation(run.conversationId).model !== model) this.push('conversation:upsert', this.store.updateConversation(run.conversationId, { model }))
    return this.agents.send(run.conversationId, message(run, current, member), [], { role: this.role(run, member, current), about: current.kind === 'work' ? `${current.title} (${titleFrom(run.task)})` : `${current.title}: ${titleFrom(run.task)}` })
  }
  private role(run: OrchestraRun, member: OrchestraMember, current: OrchestraStep): Role {
    const all = withOwn(RULE_SETS, this.store.settings().ruleSets)
    const rules = current.kind === 'plan' ? [] : [...new Set([...run.team.rules, ...member.rules])].map((id) => all.find((r) => r.id === id)?.text).filter((t) => t !== undefined)
    return {
      id: member.id, name: member.name, readOnly: current.kind === 'plan' || current.kind === 'review',
      instructions: [`${member.instructions} You are one member of a team that shares this conversation. Do only the step you are given, and end with two or three sentences on what the next member needs to know.`, ...(rules.length ? [`Follow these rules:\n\n${rules.join('\n\n')}`] : [])].join('\n\n')
    }
  }
}

const interrupted = (run: OrchestraRun): OrchestraRun => ({ ...run, status: 'stopped', steps: run.steps.map((s) => (s.status === 'running' ? { ...s, status: 'failed' } : s)) })
const step = (member: OrchestraMember, kind: OrchestraStep['kind'], title: string, instructions: string): OrchestraStep => ({ id: randomUUID(), memberId: member.id, kind, title, instructions, status: 'waiting', agentId: null, startedAt: null, endedAt: null })

/** What a member is sent. It is shown in the conversation, so it is written to be read by the person too. */
function message(run: OrchestraRun, current: OrchestraStep, member: OrchestraMember): string {
  if (current.kind === 'plan') {
    const team = run.team.members.filter((m) => m.part === 'worker').map((m) => `- ${m.name}: ${m.instructions}`)
    return `${run.task}\n\nPlan this for the team. Do not start on it. Members:\n${team.join('\n')}\n\nAnswer only with up to ${MAX_STEPS} numbered lines like this, and use as few as the task needs:\n1. Name of the member: What to do, with the files and details they need.`
  }
  if (current.kind === 'review') return `Review for ${member.name}: check whether the work above does what was asked: “${titleFrom(run.task)}”. Read the changed files. Start your answer with OK if it can stay as it is, or with FIX and a short list of what must change. Leave out matters of taste.`
  if (current.kind === 'fix') return `Fix for ${member.name}: make the changes the review asked for, and nothing else.`
  const work = run.steps.filter((s) => s.kind === 'work')
  return `Step ${work.indexOf(current) + 1} of ${work.length} for ${member.name}: ${current.instructions}${run.steps[0]!.kind === 'plan' ? '' : `\n\nThe task: ${run.task}`}`
}
