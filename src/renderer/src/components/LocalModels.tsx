import { Check, Download, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { bestLocalModel, fits, LOCAL_MODELS, modelPage, NOT_LOCAL, type Fit, type LocalModel } from '@shared/local-models'
import { plainText } from '@shared/problems'
import type { AgentInfo, LocalState } from '@shared/types'
import { api, errorText, on } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useApp } from '@/state/app'
import { Button, Dialog, IconButton, useConfirm } from './ui'

const gb = (bytes: number): string => `${(bytes / 1e9).toFixed(1)} GB`
/** Ollama leaves out the tag when it is the usual one. */
const same = (a: string, b: string): boolean => a.replace(/:latest$/, '') === b.replace(/:latest$/, '')

const SPEED: Record<Fit, [string, string]> = { fast: ['Runs well here', 'text-ok'], slow: ['Works here, but slowly', 'text-warn'], no: ['Too large for this computer', 'text-text-3'] }

/** Downloads models through Ollama and deletes them again. */
export function LocalModels({ agent, onClose }: { agent: AgentInfo; onClose: () => void }) {
  const [state, setState] = useState<LocalState | null>(null)
  const [other, setOther] = useState('')
  const [all, setAll] = useState(false)
  const confirm = useConfirm()
  const fail = (e: unknown): void => useApp.getState().notify('error', errorText(e))
  useEffect(() => { void api('local:state').then(setState).catch(fail) }, [agent.models])
  useEffect(() => on('local:pulls', (pulls) => setState((s) => s && { ...s, pulls })), [])
  const best = state ? bestLocalModel(state.hardware) : null
  const pull = (model: string): void => void api('local:pull', model).catch(fail)
  const extra = [...agent.models.map((m) => m.id), ...(state?.pulls.map((p) => p.model) ?? [])].filter((id, i, all) => all.indexOf(id) === i && !LOCAL_MODELS.some((m) => same(m.id, id)))
  const have = (id: string): boolean => agent.models.some((x) => same(x.id, id))
  const rows: LocalModel[] = [...extra.map((id) => ({ id, name: id, company: 'Your others', text: '', size: 0, memory: 0 })), ...LOCAL_MODELS]
  const hidden = state ? rows.filter((m) => m.size > 0 && !have(m.id) && fits(m, state.hardware) === 'no') : []
  const groups = [...Map.groupBy(rows.filter((m) => all || !hidden.includes(m)), (m) => m.company)].toSorted(([a], [b]) => Number(b === best?.company) - Number(a === best?.company))
  const missing = [...Map.groupBy(all ? [] : hidden, (m) => m.company)].filter(([company]) => !groups.some(([g]) => g === company))
  const none = [...missing.map(([company, list]) => ({ company, text: `The smallest, ${list[0]!.name}, needs about ${list[0]!.memory} GB of memory, or a graphics card with ${Math.ceil(list[0]!.size * 1.15)} GB.`, url: modelPage(list[0]!.id) as string | null })), ...NOT_LOCAL]
  const row = (m: LocalModel) => {
    const { hardware, free, pulls } = state!
    const now = pulls.find((p) => same(p.model, m.id))
    const full = free !== null && m.size + 2 > free
    const [speed, tone] = SPEED[fits(m, hardware)]
    return (
      <li key={m.id} className="flex items-center gap-3 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2"><span className="font-medium">{m.name}</span>{m.size > 0 && <span className={cn('text-xs', tone)}>{best?.id === m.id ? 'Best for this computer' : speed}</span>}</p>
          {m.text && <p className="text-text-2">{m.text}</p>}
          {m.size > 0 && <p className="text-xs text-text-3">{m.size} GB download, for about {m.memory} GB of memory.{full && !have(m.id) ? ' There is not enough free disk space.' : ''} <button type="button" className="text-accent-text hover:underline" aria-label={`About it: ${m.name}`} onClick={() => void api('app:openExternal', modelPage(m.id))}>About it</button></p>}
          {now?.error && <p role="alert" className="mt-1 text-danger">{plainText(now.error)}</p>}
          {now && !now.error && (
            <div className="mt-1.5">
              {now.total > 0 && <progress aria-label={`Download of ${m.name}`} className="h-1.5 w-full accent-(--accent)" value={now.done} max={now.total} />}
              <p className="text-xs text-text-3">{now.status}{now.total > 0 ? `, ${gb(now.done)} of ${gb(now.total)}` : ''}</p>
            </div>
          )}
        </div>
        {now && !now.error ? <IconButton label={`Stop downloading ${m.name}`} onClick={() => void api('local:cancel', now.model).catch(fail)}><X size={14} /></IconButton>
          : have(m.id) ? <><span className="flex items-center gap-1 text-xs text-text-2"><Check size={13} className="text-ok" />Ready</span><IconButton label={`Delete ${m.name}`} onClick={async () => { if (await confirm({ title: `Delete ${m.name} from this computer?`, body: 'You can download it again later.', action: 'Delete', danger: true })) await api('local:remove', m.id).catch(fail) }}><Trash2 size={14} /></IconButton></>
            : <Button size="sm" variant={best?.id === m.id ? 'primary' : 'secondary'} disabled={full || (!state!.installed && !state!.canInstall)} onClick={() => pull(m.id)}><Download size={13} />Download</Button>}
      </li>
    )
  }
  return (
    <Dialog open wide onClose={onClose} title="Models on this computer" description="Free, without a daily limit, and nothing you write leaves the computer. Choose one: it downloads here and connects by itself.">
      {!state ? <p role="status" className="text-text-2">Looking at this computer…</p> : (
        <>
          <dl aria-label="This computer" className="mb-3 grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-lg border border-line bg-bg/40 px-3.5 py-2.5 sm:grid-cols-4">
            {[['Memory', `${state.hardware.memory} GB`], ['Processor', state.hardware.chip || 'Unknown'], ['Graphics', state.hardware.shared ? 'Shares the memory' : state.hardware.graphics ? `${state.hardware.graphics.name}, ${state.hardware.graphics.memory} GB` : 'No card found'], ['Free disk space', state.free === null ? 'Unknown' : `${state.free} GB`]].map(([name, value]) => <div key={name} className="min-w-0"><dt className="text-xs text-text-3">{name}</dt><dd className="truncate" title={value}>{value}</dd></div>)}
          </dl>
          <p className="mb-3 text-xs text-text-3">This was read on your computer and stays there.</p>
          {!best && <p role="status" className="mb-3 rounded-md border border-warn/40 bg-warn/8 px-2.5 py-1.5">This computer has little memory for local models. The smallest may work, slowly. A free key is likely to serve you better.</p>}
          {!state.installed && <p role="status" className="mb-3 rounded-md border border-line bg-raised px-2.5 py-1.5 text-text-2">{state.canInstall ? 'Models run through Ollama, a free program. With your first model, NeuroDesk also downloads Ollama from ollama.com, checks its signature and installs it.' : 'Models run through Ollama, a free program. Install it first, with the command on the Agents page.'}</p>}
          <div className="max-h-[42vh] overflow-y-auto border-y border-line">
            {groups.map(([company, list]) => <section key={company} aria-label={company}><h3 className="pt-3 text-xs font-semibold text-text-2">{company}</h3><ul className="divide-y divide-line">{list.map(row)}</ul></section>)}
            {none.map((n) => <section key={n.company} aria-label={n.company}><h3 className="pt-3 text-xs font-semibold text-text-2">{n.company}</h3><p className="py-2 text-text-3">{n.text} {n.url && <button type="button" className="text-accent-text hover:underline" onClick={() => void api('app:openExternal', n.url!)}>About it</button>}</p></section>)}
          </div>
          {hidden.length > 0 && <Button size="sm" variant="ghost" className="mt-2" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Hide models that are too large for this computer' : `Show ${hidden.length} that ${hidden.length === 1 ? 'is' : 'are'} too large for this computer`}</Button>}
          <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); pull(other.trim()); setOther('') }}>
            <input aria-label="Another model" className="field font-mono" placeholder="Another name from ollama.com, such as qwen3:8b" value={other} onChange={(e) => setOther(e.target.value)} />
            <Button type="submit" disabled={!/^[\w.-]+(\/[\w.-]+)*(:[\w.-]+)?$/.test(other.trim())}>Download</Button>
          </form>
        </>
      )}
    </Dialog>
  )
}
