import { Check, Copy, Download, ExternalLink, KeyRound, Plus, RefreshCw, SquareTerminal, Star, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { AgentCapabilities, AgentInfo, CustomAgent } from '@shared/types'
import { api, errorText } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useApp } from '@/state/app'
import { openTerminal } from '@/components/Bottom'
import { AgentGlyph, missingText, StateDot } from '@/components/marks'
import { LocalModels } from '@/components/LocalModels'
import { Button, Dialog, IconButton, Page, useConfirm } from '@/components/ui'

const CAPABILITIES: [keyof AgentCapabilities, string][] = [['resume', 'Resumes sessions'], ['approvals', 'Asks for approval here'], ['images', 'Accepts images'], ['effort', 'Reasoning effort'], ['usage', 'Reports usage']]
const fail = (e: unknown): void => useApp.getState().notify('error', errorText(e))

/** Services with an OpenAI-compatible chat interface, as their own documentation gives the address. */
const PRESETS: { name: string; baseUrl: string; hint: string }[] = [
  { name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', hint: 'One key for models from many companies' },
  { name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', hint: 'Open models, answered quickly' },
  { name: 'Mistral', baseUrl: 'https://api.mistral.ai/v1', hint: 'Mistral and Codestral models' },
  { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', hint: 'DeepSeek models' },
  { name: 'LM Studio', baseUrl: 'http://127.0.0.1:1234/v1', hint: 'Models on this computer, no key needed' }
]

export default function Agents() {
  const agents = useApp((s) => s.agents)
  const [adding, setAdding] = useState<null | 'program' | 'key'>(null)
  const [refreshing, setRefreshing] = useState(false)
  const free = (a: AgentInfo): boolean => a.free !== null
  const groups: { title: string; text: string; list: AgentInfo[]; add?: ReactNode }[] = [
    { title: 'Free to use', text: 'Official ways to use these models without paying, with the limits each company sets. Paid models need that company\'s key or plan.', // Codex goes last, because a free account is not certain to work there.
      list: agents.filter(free).toSorted((a, b) => Number(a.id === 'codex') - Number(b.id === 'codex')) },
    { title: 'With a paid API key', text: 'Paste a key and start. Nothing to install. Each company has its own key and bills you for what you use.', list: agents.filter((a) => a.setup === 'key' && !free(a)), add: <Button onClick={() => setAdding('key')}><Plus size={14} />Add provider</Button> },
    { title: 'Installed agents', text: 'Full coding agents. Each one signs in through its own company, so a subscription you already pay for works here.', list: agents.filter((a) => a.setup === 'program' && !free(a)), add: <Button onClick={() => setAdding('program')}><Plus size={14} />Add agent</Button> }
  ]
  return (
    <Page title="Agents" description="Whatever is signed in, has a key or runs on this computer connects by itself. You can use several and switch between them in the middle of a task." actions={
      <Button disabled={refreshing} onClick={() => { setRefreshing(true); void api('agents:refresh').catch(fail).finally(() => setRefreshing(false)) }}><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />Look again</Button>
    }>
      {groups.map((g) => (
        <section key={g.title} aria-label={g.title} className="mb-9">
          <header className="mb-2 flex items-end gap-4"><div className="flex-1"><h2 className="text-base font-semibold">{g.title}</h2><p className="max-w-[64ch] text-text-2">{g.text}</p></div>{g.add}</header>
          <div className="divide-y divide-line border-y border-line">{g.list.map((a) => <Row key={a.id} agent={a} />)}</div>
        </section>
      ))}
      {adding === 'program' && <AddAgent onClose={() => setAdding(null)} />}
      {adding === 'key' && <AddProvider onClose={() => setAdding(null)} />}
    </Page>
  )
}

function AddProvider({ onClose }: { onClose: () => void }) {
  const settings = useApp((s) => s.settings)
  const [name, setName] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [key, setKey] = useState('')
  const [saving, setSaving] = useState(false)
  const save = async (): Promise<void> => {
    setSaving(true)
    const id = `key:${crypto.randomUUID()}`
    try {
      useApp.setState({ settings: await api('settings:set', { customProviders: [...settings.customProviders, { id, name: name.trim(), baseUrl: baseUrl.trim() }] }) })
      await api('agents:refresh')
      if (key.trim()) await api('agents:setApiKey', id, key.trim())
      else await api('agents:connect', id)
      onClose()
    } catch (e) {
      fail(e)
      setSaving(false)
    }
  }
  return (
    <Dialog open onClose={onClose} title="Add a provider" description="Works with any service or local server that offers an OpenAI-compatible chat interface. Models that can use tools work best.">
      <div className="mb-4 flex flex-wrap gap-1.5">{PRESETS.map((p) => <Button key={p.name} size="sm" title={p.hint} aria-pressed={baseUrl === p.baseUrl} onClick={() => { setName(p.name); setBaseUrl(p.baseUrl) }}>{p.name}</Button>)}</div>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <label className="block"><span className="mb-1 block text-text-2">Name</span><input autoFocus className="field" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="block"><span className="mb-1 block text-text-2">Address, usually ending in /v1</span><input className="field font-mono" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://" /></label>
        <label className="block"><span className="mb-1 block text-text-2">API key{baseUrl.startsWith('http:') ? ', if the server needs one' : ''}</span><input type="password" autoComplete="off" className="field font-mono" value={key} onChange={(e) => setKey(e.target.value)} /></label>
        <div className="flex justify-end gap-2 pt-1"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={saving || !name.trim() || !baseUrl.trim() || (baseUrl.startsWith('https:') && key.trim().length < 8)}>{saving ? 'Connecting…' : 'Add and connect'}</Button></div>
      </form>
    </Dialog>
  )
}

const isLinux = navigator.userAgent.includes('Linux')
function Row({ agent: a }: { agent: AgentInfo }) {
  const settings = useApp((s) => s.settings)
  const { setSettings, notify } = useApp.getState()
  const [testing, setTesting] = useState(false)
  const [keyOpen, setKeyOpen] = useState(false)
  const [modelsOpen, setModelsOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const confirm = useConfirm()
  const isDefault = settings.defaultAgent === a.id
  const status = !a.installed ? missingText(a) : a.connected ? 'Connected' : a.auth === 'signed-out' ? (a.setup === 'key' ? 'Key not accepted' : 'Signed out') : a.auth === 'signed-in' ? (a.setup === 'key' ? 'Key saved, not connected yet' : 'Signed in, not connected yet') : a.setup === 'key' ? 'Key saved, not connected yet' : 'Installed, not connected yet'
  const connect = async (): Promise<void> => {
    setTesting(true)
    try {
      const next = (await api('agents:connect', a.id)).find((x) => x.id === a.id)
      if (next?.connected) notify('success', `${a.name} answered${next.models.length ? ` with ${next.models.length} models` : ''}.`)
    } catch (e) {
      fail(e)
    } finally {
      setTesting(false)
    }
  }
  const signIn = async (): Promise<void> => {
    try {
      const { url, command } = await api('agents:login', a.id)
      if (url) notify('info', `Finish signing in in your browser. ${a.name} then connects by itself.`)
      else if (command) await openTerminal(command)
      await api('agents:expect', a.id)
    } catch (e) {
      fail(e)
    }
  }
  const install = async (): Promise<void> => {
    try {
      // The company's own installer runs in the terminal, where the person can see what it does.
      if (a.installHelp.command) await openTerminal(a.installHelp.command)
      else await api('app:openExternal', a.installHelp.url)
      await api('agents:expect', a.id)
    } catch (e) {
      fail(e)
    }
  }
  return (
    <article className="flex gap-4 py-5">
      <AgentGlyph id={a.id} size={36} className={a.installed ? '' : 'opacity-45 grayscale'} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-[15px] font-semibold">{a.name}</h2>
          <span className="flex items-center gap-1.5 text-text-2"><StateDot state={!a.installed ? 'offline' : a.error ? 'error' : a.auth === 'signed-out' ? 'waiting' : 'idle'} />{status}</span>
          {isDefault && <span className="text-xs text-accent-text">Default</span>}
          {a.activeSessions > 0 && <span className="text-xs text-text-3">{a.activeSessions} open {a.activeSessions === 1 ? 'session' : 'sessions'}</span>}
        </div>
        <p className="mt-0.5 text-text-2">{a.description}</p>
        {a.free && <p className="mt-1 max-w-[68ch] text-ok">{a.free}</p>}
        {a.notice && <p className="mt-1 max-w-[68ch] text-text-3">{a.notice}</p>}
        {a.error && <p role="alert" className="selectable mt-2 rounded-md border border-danger/40 bg-danger/8 px-2.5 py-1.5 [overflow-wrap:anywhere]">{a.error}</p>}
        {a.installed ? (
          <>
            <p className="selectable mt-2 text-xs text-text-3">{[a.version && `Version ${a.version}`, a.authDetail, a.models.length > 0 && `${a.models.length} models`, a.executable].filter(Boolean).join('  ·  ')}</p>
            <ul className="mt-1.5 flex flex-wrap gap-x-4 text-xs text-text-2">{CAPABILITIES.filter(([k]) => a.capabilities[k]).map(([k, label]) => <li key={k} className="flex items-center gap-1"><Check size={11} className="text-ok" />{label}</li>)}</ul>
          </>
        ) : !a.custom && a.setup === 'program' && (
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {a.installHelp.command && <code className="selectable rounded-md border border-line bg-bg/50 px-2 py-1 font-mono text-xs">{a.installHelp.command}</code>}
            {a.installHelp.command && <IconButton label={copied ? 'Copied' : 'Copy command'} onClick={() => void navigator.clipboard.writeText(a.installHelp.command).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) })}>{copied ? <Check size={13} /> : <Copy size={13} />}</IconButton>}
            {a.installHelp.command && <Button size="sm" variant="ghost" onClick={() => void api('app:openExternal', a.installHelp.url)}>Instructions<ExternalLink size={12} /></Button>}
          </div>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1.5">
        {a.setup === 'program' && !a.custom && !a.installed && (a.id !== 'ollama' || isLinux) && <Button variant="primary" onClick={() => void install()}><Download size={13} />{a.installHelp.command ? 'Install' : 'Get the installer'}</Button>}
        {a.id === 'ollama' && <Button variant={a.models.length ? 'secondary' : 'primary'} onClick={() => setModelsOpen(true)}><Download size={13} />Download models</Button>}
        {a.setup === 'key' && !a.installed && <><Button variant="primary" onClick={() => setKeyOpen(true)}><KeyRound size={13} />Add key</Button>{a.installHelp.url && <Button variant="ghost" size="sm" onClick={() => void api('app:openExternal', a.installHelp.url)}>Get a key<ExternalLink size={12} /></Button>}</>}
        {a.installed && (a.connected ? <Button onClick={() => void api('agents:disconnect', a.id).catch(fail)}>Disconnect</Button> : <Button variant={a.auth === 'signed-out' ? 'secondary' : 'primary'} disabled={testing} onClick={() => void connect()}>{testing ? 'Connecting…' : 'Connect'}</Button>)}
        {a.installed && a.auth === 'signed-out' && a.loginCommand && <Button variant="primary" onClick={() => void signIn()}>{a.id === 'codex' ? <ExternalLink size={13} /> : <SquareTerminal size={13} />}Sign in</Button>}
        <span className="flex">
          {a.installed && !isDefault && <IconButton label="Make default" onClick={() => void setSettings({ defaultAgent: a.id })}><Star size={14} /></IconButton>}
          {a.apiKeyEnv && (a.setup === 'program' || a.installed) && <IconButton label={a.hasApiKey ? 'Change API key' : 'Use an API key'} active={a.hasApiKey} onClick={() => setKeyOpen(true)}><KeyRound size={14} /></IconButton>}
          {a.custom && <IconButton label="Remove" onClick={async () => {
            if (await confirm({ title: `Remove ${a.name}?`, body: a.setup === 'key' ? 'Its saved key is deleted. Conversations that used it are kept.' : 'Conversations that used it are kept.', action: 'Remove', danger: true })) await setSettings({ customAgents: settings.customAgents.filter((c) => c.id !== a.id), customProviders: settings.customProviders.filter((c) => c.id !== a.id), ...(isDefault ? { defaultAgent: 'claude' } : {}) })
          }}><Trash2 size={14} /></IconButton>}
        </span>
      </div>
      {keyOpen && <KeyDialog agent={a} onClose={() => setKeyOpen(false)} />}
      {modelsOpen && <LocalModels agent={a} onClose={() => setModelsOpen(false)} />}
    </article>
  )
}

export function KeyDialog({ agent: a, onClose }: { agent: AgentInfo; onClose: () => void }) {
  const [key, setKey] = useState('')
  const [saving, setSaving] = useState(false)
  const save = async (value: string | null): Promise<void> => {
    setSaving(true)
    try {
      const next = (await api('agents:setApiKey', a.id, value)).find((x) => x.id === a.id)
      if (!value) useApp.getState().notify('success', 'Key removed.')
      else if (next?.connected) {
        const { settings, agents, setSettings, notify } = useApp.getState()
        notify('success', `${a.name} is connected, with ${next.models.length} models.`)
        // A default that cannot start would make the first conversation fail.
        if (!agents.find((x) => x.id === settings.defaultAgent)?.installed) await setSettings({ defaultAgent: a.id })
      }
      else if (a.setup === 'program') useApp.getState().notify('success', 'Key saved.')
      onClose()
    } catch (e) {
      fail(e)
      setSaving(false)
    }
  }
  return (
    <Dialog open onClose={onClose} title={`${a.name} API key`} description={`Encrypted with your system's credential storage and ${a.setup === 'key' ? `sent only to ${a.provider}` : `given only to ${a.name}, as ${a.apiKeyEnv}`}. ${a.provider} counts usage against this key.`}>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void save(key) }}>
        <input autoFocus type="password" autoComplete="off" className="field font-mono" aria-label="API key" placeholder={a.hasApiKey ? 'A key is saved. Enter a new one to replace it' : 'Paste your key'} value={key} onChange={(e) => setKey(e.target.value)} />
        <Button type="submit" variant="primary" disabled={saving || key.trim().length < 8}>{saving ? 'Checking…' : 'Save key'}</Button>
      </form>
      {a.hasApiKey && <Button variant="danger" className="mt-3" onClick={() => void save(null)}>Remove saved key</Button>}
    </Dialog>
  )
}

const DEFAULT_COLORS = { primary: '#8b7cf6', accent: '#7db2ff', secondary: '#5b6bf0', background: '#0c0c11' }
function AddAgent({ onClose }: { onClose: () => void }) {
  const settings = useApp((s) => s.settings)
  const [name, setName] = useState('')
  const [command, setCommand] = useState('')
  const [palette, setPalette] = useState(DEFAULT_COLORS)
  const save = async (): Promise<void> => {
    // Splits on spaces but keeps quoted parts together.
    const [bin = '', ...args] = (command.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((p) => p.replace(/^(['"])(.*)\1$/, '$2'))
    const agent: CustomAgent = { id: `custom:${crypto.randomUUID()}`, name: name.trim(), command: bin, args, palette }
    await useApp.getState().setSettings({ customAgents: [...settings.customAgents, agent] })
    onClose()
  }
  return (
    <Dialog open onClose={onClose} title="Add an agent" description="Works with any agent that supports the Agent Client Protocol, such as OpenCode. NeuroDesk runs this command on your computer, so only add programs you trust.">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <label className="block"><span className="mb-1 block text-text-2">Name</span><input autoFocus className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="OpenCode" /></label>
        <label className="block"><span className="mb-1 block text-text-2">Command that starts it in protocol mode</span><input className="field font-mono" value={command} onChange={(e) => setCommand(e.target.value)} placeholder="opencode acp" /></label>
        <fieldset><legend className="mb-1 text-text-2">Colours</legend>
          <div className="flex gap-4">{(Object.keys(palette) as (keyof typeof palette)[]).map((k) => <label key={k} className="flex items-center gap-1.5 text-xs text-text-2 capitalize"><input type="color" value={palette[k]} onChange={(e) => setPalette({ ...palette, [k]: e.target.value })} className={cn('size-7 rounded border border-line bg-transparent')} />{k}</label>)}</div>
        </fieldset>
        <div className="flex justify-end gap-2 pt-1"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={!name.trim() || !command.trim()}>Add agent</Button></div>
      </form>
    </Dialog>
  )
}
