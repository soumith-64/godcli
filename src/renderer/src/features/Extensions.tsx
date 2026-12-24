import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { McpServer } from '@shared/types'
import { api, errorText } from '@/lib/api'
import { useApp } from '@/state/app'
import { Button, Dialog, Empty, IconButton, Page, Switch, useConfirm } from '@/components/ui'

const fail = (e: unknown): void => useApp.getState().notify('error', errorText(e))
type Draft = Omit<McpServer, 'id' | 'enabled'> & { id: string | null }
const BLANK: Draft = { id: null, name: '', command: '', args: [], url: '', secrets: [] }

/** Set up as each project's own instructions say. Nothing is installed until the person adds one. */
const PRESETS: { label: string; hint: string; draft: Partial<Draft> }[] = [
  { label: 'Playwright', hint: 'Lets agents use a web browser', draft: { name: 'playwright', command: 'npx', args: ['-y', '@playwright/mcp@latest'] } },
  { label: 'Chrome DevTools', hint: 'Lets agents inspect a page in Chrome', draft: { name: 'chrome', command: 'npx', args: ['-y', 'chrome-devtools-mcp@latest'] } },
  { label: 'Context7', hint: 'Current documentation for libraries', draft: { name: 'context7', command: 'npx', args: ['-y', '@upstash/context7-mcp@latest'] } },
  { label: 'GitHub', hint: 'Issues and pull requests, with your own token', draft: { name: 'github', url: 'https://api.githubcopilot.com/mcp/', secrets: ['Authorization'] } }
]

/** Splits a typed command into words, keeping quoted parts together. */
export const splitWords = (line: string): string[] => [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]!)
const joinWords = (words: string[]): string => words.map((w) => (/\s|^$/.test(w) ? `"${w}"` : w)).join(' ')

export default function Extensions() {
  const servers = useApp((s) => s.settings.mcpServers)
  const [editing, setEditing] = useState<Draft | null>(null)
  const [tools, setTools] = useState<Record<string, string[] | 'checking'>>({})
  const confirm = useConfirm()
  const save = (next: McpServer[]): Promise<void> => useApp.getState().setSettings({ mcpServers: next })
  const check = async (id: string): Promise<void> => {
    setTools((t) => ({ ...t, [id]: 'checking' }))
    try {
      const found = await api('mcp:test', id)
      setTools((t) => ({ ...t, [id]: found }))
    } catch (e) {
      setTools(({ [id]: _gone, ...rest }) => rest)
      fail(e)
    }
  }
  return (
    <Page title="Extensions" description="Extra tools for every agent, through the open Model Context Protocol. Agents ask before they use one, and read-only conversations get none." actions={<Button variant="primary" onClick={() => setEditing(BLANK)}><Plus size={14} />Add extension</Button>}>
      {servers.length === 0 && <Empty icon={null} title="No extensions yet">Add one to let your agents use a browser, look up documentation or work with another service.</Empty>}
      <ul className="divide-y divide-line">
        {servers.map((s) => {
          const found = tools[s.id]
          return (
            <li key={s.id} className="flex items-center gap-4 py-3">
              <Switch label={`Use ${s.name}`} checked={s.enabled} onChange={(enabled) => void save(servers.map((x) => (x.id === s.id ? { ...x, enabled } : x)))} />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{s.name}</p>
                <p className="selectable truncate font-mono text-xs text-text-3">{s.url || joinWords([s.command, ...s.args])}</p>
                {Array.isArray(found) && <p className="mt-1 text-text-2">{found.length === 0 ? 'It works, but offers no tools.' : `${found.length} ${found.length === 1 ? 'tool' : 'tools'}: ${found.slice(0, 12).join(', ')}${found.length > 12 ? '…' : ''}`}</p>}
              </div>
              <Button size="sm" disabled={found === 'checking'} onClick={() => void check(s.id)}>{found === 'checking' ? 'Starting…' : 'Test'}</Button>
              <IconButton label={`Edit ${s.name}`} onClick={() => setEditing(s)}><Pencil size={14} /></IconButton>
              <IconButton label={`Remove ${s.name}`} onClick={async () => { if (await confirm({ title: `Remove ${s.name}?`, body: 'Agents can no longer use it, and its saved values are deleted.', action: 'Remove', danger: true })) void save(servers.filter((x) => x.id !== s.id)) }}><Trash2 size={14} /></IconButton>
            </li>
          )
        })}
      </ul>
      {editing && <Edit draft={editing} onClose={() => setEditing(null)} onSaved={(id) => { setEditing(null); void check(id) }} />}
    </Page>
  )
}

function Edit({ draft, onClose, onSaved }: { draft: Draft; onClose: () => void; onSaved: (id: string) => void }) {
  const [d, setD] = useState(draft)
  const [line, setLine] = useState(draft.url || joinWords(draft.command ? [draft.command, ...draft.args] : []))
  const [secrets, setSecrets] = useState(draft.secrets.map((name) => ({ name, value: '' })))
  const [saved, setSaved] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  useEffect(() => { void api('mcp:secrets').then(setSaved).catch(fail) }, [])
  const isUrl = /^https?:\/\//i.test(line.trim())
  const save = async (): Promise<void> => {
    setBusy(true)
    const id = d.id ?? crypto.randomUUID()
    const [command = '', ...args] = isUrl ? [] : splitWords(line)
    const named = secrets.filter((s) => s.name.trim())
    const { settings } = useApp.getState()
    const next: McpServer = { id, name: d.name.trim(), command, args, url: isUrl ? line.trim() : '', secrets: named.map((s) => s.name.trim()), enabled: settings.mcpServers.find((s) => s.id === id)?.enabled ?? true }
    try {
      const mcpServers = settings.mcpServers.some((s) => s.id === id) ? settings.mcpServers.map((s) => (s.id === id ? next : s)) : [...settings.mcpServers, next]
      useApp.setState({ settings: await api('settings:set', { mcpServers }) })
      for (const s of named) if (s.value) await api('mcp:setSecret', id, s.name.trim(), s.value)
      onSaved(id)
    } catch (e) {
      fail(e)
      setBusy(false)
    }
  }
  return (
    <Dialog open onClose={onClose} title={d.id ? `Edit ${draft.name}` : 'Add an extension'} description="An extension is a program that runs on your computer, or a web address. Only add ones you trust.">
      {!d.id && <div className="mb-4 flex flex-wrap gap-1.5">{PRESETS.map((p) => <Button key={p.label} size="sm" title={p.hint} onClick={() => { const next = { ...BLANK, ...p.draft }; setD(next); setLine(next.url || joinWords([next.command, ...next.args])); setSecrets(next.secrets.map((name) => ({ name, value: '' }))) }}>{p.label}</Button>)}</div>}
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <label className="block"><span className="mb-1 block text-text-2">Name</span><input autoFocus className="field" pattern="[\w\-]{1,30}" title="Letters, numbers, - and _" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></label>
        <label className="block"><span className="mb-1 block text-text-2">Command or web address</span><input className="field font-mono text-xs" placeholder="npx -y @scope/server, or https://…" value={line} onChange={(e) => setLine(e.target.value)} /></label>
        <fieldset>
          <legend className="mb-1 text-text-2">{isUrl ? 'Request headers' : 'Environment variables'}</legend>
          <p className="mb-2 text-xs text-text-3">Values are encrypted by your operating system and only given to this extension.{isUrl && ' For a token, the Authorization header usually reads “Bearer” and then the token.'}</p>
          {secrets.map((s, i) => (
            <div key={i} className="mb-2 flex gap-2">
              <input aria-label="Name" className="field w-2/5 font-mono text-xs" placeholder="NAME" value={s.name} onChange={(e) => setSecrets(secrets.with(i, { ...s, name: e.target.value }))} />
              <input aria-label={`Value of ${s.name || 'this entry'}`} type="password" autoComplete="off" className="field font-mono text-xs" placeholder={d.id && saved.includes(`mcp:${d.id}:${s.name}`) ? 'Saved. Type to replace it.' : 'Value'} value={s.value} onChange={(e) => setSecrets(secrets.with(i, { ...s, value: e.target.value }))} />
              <IconButton label="Remove this value" onClick={() => setSecrets(secrets.toSpliced(i, 1))}><Trash2 size={13} /></IconButton>
            </div>
          ))}
          <Button size="sm" variant="ghost" onClick={() => setSecrets([...secrets, { name: '', value: '' }])}><Plus size={13} />Add a value</Button>
        </fieldset>
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={busy || !d.name.trim() || !line.trim()}>Save and test</Button></div>
      </form>
    </Dialog>
  )
}
