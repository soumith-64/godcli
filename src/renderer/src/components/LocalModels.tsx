import { Check, Download, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { bestLocalModel, LOCAL_MODELS } from '@shared/local-models'
import type { AgentInfo, LocalState } from '@shared/types'
import { api, errorText, on } from '@/lib/api'
import { useApp } from '@/state/app'
import { Button, Dialog, IconButton, useConfirm } from './ui'

const gb = (bytes: number): string => `${(bytes / 1e9).toFixed(1)} GB`
/** Ollama leaves out the tag when it is the usual one. */
const same = (a: string, b: string): boolean => a.replace(/:latest$/, '') === b.replace(/:latest$/, '')

/** Downloads models through Ollama and deletes them again. */
export function LocalModels({ agent, onClose }: { agent: AgentInfo; onClose: () => void }) {
  const [state, setState] = useState<LocalState | null>(null)
  const [other, setOther] = useState('')
  const confirm = useConfirm()
  const fail = (e: unknown): void => useApp.getState().notify('error', errorText(e))
  useEffect(() => { void api('local:state').then(setState).catch(fail) }, [agent.models])
  useEffect(() => on('local:pulls', (pulls) => setState((s) => s && { ...s, pulls })), [])
  const best = state ? bestLocalModel(state.memory) : null
  const pull = (model: string): void => void api('local:pull', model).catch(fail)
  const extra = [...agent.models.map((m) => m.id), ...(state?.pulls.map((p) => p.model) ?? [])].filter((id, i, all) => all.indexOf(id) === i && !LOCAL_MODELS.some((m) => same(m.id, id)))
  const rows = [...LOCAL_MODELS, ...extra.map((id) => ({ id, name: id, text: '', size: 0, memory: 0 }))]
  return (
    <Dialog open onClose={onClose} title="Models on this computer" description={state ? `This computer has ${state.memory} GB of memory${state.free === null ? '' : ` and ${state.free} GB of free disk space`}. Models are free, work without the internet, and nothing you write leaves the computer.` : 'Looking at this computer…'}>
      {state && (
        <>
          {!best && <p role="status" className="mb-3 rounded-md border border-warn/40 bg-warn/8 px-2.5 py-1.5">This computer has little memory for local models. The smallest may work, slowly. A free key is likely to serve you better.</p>}
          <ul className="max-h-[46vh] divide-y divide-line overflow-y-auto border-y border-line">
            {rows.map((m) => {
              const have = agent.models.some((x) => same(x.id, m.id))
              const now = state.pulls.find((p) => same(p.model, m.id))
              const tight = m.memory > state.memory * 1.1
              const full = state.free !== null && m.size + 2 > state.free
              return (
                <li key={m.id} className="flex items-center gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2"><span className="font-medium">{m.name}</span>{best?.id === m.id && <span className="text-xs text-ok">Best for this computer</span>}</p>
                    {m.text && <p className="text-text-2">{m.text}</p>}
                    {m.size > 0 && <p className="text-xs text-text-3">{m.size} GB download. Needs a computer with about {m.memory} GB of memory{tight ? ', more than this one has' : ''}.{full && !have ? ' There is not enough free disk space.' : ''}</p>}
                    {now?.error && <p role="alert" className="mt-1 text-danger">{now.error}</p>}
                    {now && !now.error && (
                      <div className="mt-1.5">
                        {now.total > 0 && <progress aria-label={`Download of ${m.name}`} className="h-1.5 w-full accent-(--accent)" value={now.done} max={now.total} />}
                        <p className="text-xs text-text-3">{now.status}{now.total > 0 ? `, ${gb(now.done)} of ${gb(now.total)}` : ''}</p>
                      </div>
                    )}
                  </div>
                  {now && !now.error ? <IconButton label={`Stop downloading ${m.name}`} onClick={() => void api('local:cancel', now.model).catch(fail)}><X size={14} /></IconButton>
                    : have ? <><span className="flex items-center gap-1 text-xs text-text-2"><Check size={13} className="text-ok" />Ready</span><IconButton label={`Delete ${m.name}`} onClick={async () => { if (await confirm({ title: `Delete ${m.name} from this computer?`, body: 'You can download it again later.', action: 'Delete', danger: true })) await api('local:remove', m.id).catch(fail) }}><Trash2 size={14} /></IconButton></>
                      : <Button size="sm" variant={best?.id === m.id ? 'primary' : 'secondary'} disabled={full} onClick={() => pull(m.id)}><Download size={13} />Download</Button>}
                </li>
              )
            })}
          </ul>
          <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); pull(other.trim()); setOther('') }}>
            <input aria-label="Another model" className="field font-mono" placeholder="Another name from ollama.com, such as qwen3:8b" value={other} onChange={(e) => setOther(e.target.value)} />
            <Button type="submit" disabled={!/^[\w.-]+(\/[\w.-]+)*(:[\w.-]+)?$/.test(other.trim())}>Download</Button>
          </form>
        </>
      )}
    </Dialog>
  )
}
