import { ShieldAlert } from 'lucide-react'
import type { ApprovalDecision, ApprovalRequest } from '@shared/types'
import { api, errorText } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useApp } from '@/state/app'
import { AgentGlyph } from './marks'
import { Button } from './ui'

export function Approval({ request: r }: { request: ApprovalRequest }) {
  const agent = useApp((s) => s.agents.find((a) => a.id === r.agentId)?.name ?? r.agentId)
  const decide = (d: ApprovalDecision) => () => void api('approvals:resolve', r.id, d).catch((e: unknown) => useApp.getState().notify('error', errorText(e)))
  const high = r.risk === 'high'
  return (
    <section aria-label="Approval needed" className={cn('animate-pop rounded-xl border bg-raised p-3.5', high ? 'border-danger/50' : 'border-warn/45')}>
      <div className="flex items-start gap-2.5">
        {high ? <ShieldAlert size={18} className="mt-0.5 shrink-0 text-danger" /> : <AgentGlyph id={r.agentId} size={18} />}
        <div className="min-w-0 flex-1">
          <p className="font-medium [overflow-wrap:anywhere]">{agent} wants to {r.title[0]?.toLowerCase()}{r.title.slice(1)}</p>
          {r.reason && <p className={cn('mt-0.5', high ? 'text-danger' : 'text-text-2')}>{r.reason}</p>}
        </div>
      </div>
      {r.detail && (
        <pre className="selectable mt-2.5 max-h-56 overflow-auto rounded-md border border-line bg-bg/60 p-2.5 font-mono text-xs whitespace-pre-wrap">
          {r.detail.split('\n').map((line, i) => <span key={i} className={cn('block min-h-4', r.kind === 'edit' && line.startsWith('+') && 'text-ok', r.kind === 'edit' && line.startsWith('-') && 'text-danger')}>{line}</span>)}
        </pre>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="primary" onClick={decide('once')}>Approve once</Button>
        {!high && <Button onClick={decide('session')}>{r.kind === 'edit' ? 'Approve all edits in this conversation' : 'Always approve this here'}</Button>}
        {!high && r.kind === 'command' && <Button onClick={decide('commands')}>Allow all commands here</Button>}
        <Button onClick={decide('reject')}>Reject</Button>
        <span className="flex-1" />
        <Button variant="danger" onClick={decide('cancel')}>Stop task</Button>
      </div>
    </section>
  )
}
