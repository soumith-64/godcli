import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { PALETTES } from '@shared/themes'
import { guessRegion, REGIONS } from '@shared/season'
import type { PermissionProfile, Role, Settings as Values, StorageStats, ThemeId } from '@shared/types'
import { api, errorText } from '@/lib/api'
import { COMMANDS } from '@/lib/commands'
import { bytes, cn, mod } from '@/lib/utils'
import { useApp } from '@/state/app'
import { PERMISSIONS } from '@/components/Composer'
import { Logo } from '@/components/marks'
import { SpeechModel } from '@/components/Voice'
import { Button, Dialog, IconButton, Select, Switch, useConfirm } from '@/components/ui'

interface Row { label: string; hint?: string; control: ReactNode; stacked?: boolean }
const fail = (e: unknown): void => useApp.getState().notify('error', errorText(e))

function Slider({ value, onChange, min, max, step, label, format }: { value: number; onChange: (v: number) => void; min: number; max: number; step: number; label: string; format: (v: number) => string }) {
  return <span className="flex items-center gap-3"><input type="range" aria-label={label} className="w-36 accent-primary" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} /><span className="w-12 text-right text-text-2 tabular-nums">{format(value)}</span></span>
}

/** A whole number that is saved when the field is left. */
function Amount({ label, value, onSave }: { label: string; value: number; onSave: (n: number) => void }) {
  const [text, setText] = useState(String(value))
  const save = (): void => {
    const n = Math.round(Number(text))
    if (n >= 1 && n <= 100_000) { if (n !== value) onSave(n) } else setText(String(value))
  }
  return <input className="field w-24 text-right tabular-nums" inputMode="numeric" aria-label={label} value={text} onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') save() }} />
}

export function ThemePicker() {
  const s = useApp((state) => state.settings)
  const set = useApp.getState().setSettings
  return (
    <div className="flex flex-wrap gap-2">
      {(['auto', ...Object.keys(PALETTES)] as ('auto' | ThemeId)[]).map((id) => {
        const p = id === 'auto' ? null : PALETTES[id]
        return (
          <button key={id} type="button" aria-pressed={s.theme === id} onClick={() => void set({ theme: id })} className={cn('w-[104px] overflow-hidden rounded-lg border border-line text-left text-xs hover:border-text-3', s.theme === id && 'border-accent ring-1 ring-accent')}>
            <span className="block h-11" style={{ background: p ? `radial-gradient(80% 110% at 15% 0%, ${p.primary}, transparent 70%), radial-gradient(70% 100% at 100% 100%, ${p.secondary}, transparent 75%), ${p.background}` : `linear-gradient(100deg, ${PALETTES.claude.primary}, ${PALETTES.codex.primary} 50%, ${PALETTES.gemini.primary})` }} />
            <span className="block px-2 py-1.5">{p?.name ?? 'Follow agent'}</span>
          </button>
        )
      })}
    </div>
  )
}

export default function Settings() {
  const s = useApp((state) => state.settings)
  const info = useApp((state) => state.info)
  const agents = useApp((state) => state.agents)
  const [query, setQuery] = useState('')
  const [section, setSection] = useState('Appearance')
  const confirm = useConfirm()
  const set = (patch: Partial<Values>): void => void useApp.getState().setSettings(patch)
  const toggle = (key: { [K in keyof Values]: Values[K] extends boolean ? K : never }[keyof Values], label: string, hint?: string): Row => ({ label, ...(hint ? { hint } : {}), control: <Switch label={label} checked={s[key]} onChange={(v) => set({ [key]: v })} /> })

  const sections: Record<string, Row[]> = {
    Appearance: [
      { label: 'Theme', hint: 'The interface takes on the colours of the agent you are using, unless you choose one.', control: <ThemePicker />, stacked: true },
      { label: 'Mode', control: <Select label="Mode" value={s.colorMode} onChange={(v) => set({ colorMode: v })} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }]} /> },
      toggle('transparency', 'Transparent panels'),
      { label: 'Interface size', control: <Slider label="Interface size" value={s.uiScale} min={0.8} max={1.5} step={0.05} onChange={(v) => set({ uiScale: v })} format={(v) => `${Math.round(v * 100)}%`} /> }
    ],
    'Seasons and light': [
      toggle('environmentEffects', 'Background effects', 'Drawn behind the panels, and faded while you type.'),
      { label: 'Around the message box', hint: 'Moves away from the pointer, and stays behind the conversation.', control: <Select label="Around the message box" value={s.chatEffect} onChange={(v) => set({ chatEffect: v })} options={[{ value: 'snow', label: 'Snow' }, { value: 'particles', label: 'Floating particles' }, { value: 'off', label: 'Nothing' }]} /> },
      { label: 'Season', control: <Select label="Season" value={s.season} onChange={(v) => set({ season: v })} options={[{ value: 'auto', label: 'Follow the calendar' }, { value: 'none', label: 'None' }, { value: 'winter', label: 'Winter, with snow' }, { value: 'spring', label: 'Spring' }, { value: 'summer', label: 'Summer' }, { value: 'autumn', label: 'Autumn' }, { value: 'monsoon', label: 'Monsoon' }]} /> },
      { label: 'Region', hint: 'Decides when each season falls. Your location is never looked up.', control: <Select label="Region" value={s.region} onChange={(v) => set({ region: v })} options={[{ value: 'auto', label: `From time zone (${REGIONS.find((r) => r.id === guessRegion(info?.timeZone ?? ''))?.name})` }, ...REGIONS.map((r) => ({ value: r.id, label: r.name }))]} /> },
      toggle('timeLighting', 'Light that follows the time of day'),
      { label: 'Intensity', control: <Slider label="Intensity" value={s.animationIntensity} min={0} max={1} step={0.1} onChange={(v) => set({ animationIntensity: v })} format={(v) => `${Math.round(v * 100)}%`} /> },
      toggle('batterySaver', 'Battery saver', 'Turns background effects off.')
    ],
    Accessibility: [
      { label: 'Reduce motion', control: <Select label="Reduce motion" value={s.reducedMotion} onChange={(v) => set({ reducedMotion: v })} options={[{ value: 'system', label: 'Follow the system' }, { value: 'on', label: 'On' }, { value: 'off', label: 'Off' }]} /> },
      toggle('highContrast', 'High contrast', 'Stronger text and borders, solid panels, no background effects.')
    ],
    Agents: [
      toggle('switchWhenBusy', 'Use another model when yours is busy', 'For Google models. Another Google model answers, and you see which one.'),
      toggle('followAgent', 'Show files and commands as an agent works', 'Opens beside the conversation when an agent writes a file or runs a command.'),
      { label: 'Default agent', control: <Select label="Default agent" value={s.defaultAgent} onChange={(v) => set({ defaultAgent: v })} options={agents.map((a) => ({ value: a.id, label: a.name }))} /> },
      { label: 'Permissions for new conversations', hint: PERMISSIONS[s.defaultPermission].hint, control: <Select label="Permissions" value={s.defaultPermission} onChange={(v) => set({ defaultPermission: v })} options={(Object.keys(PERMISSIONS) as PermissionProfile[]).map((p) => ({ value: p, label: PERMISSIONS[p].label }))} /> },
      toggle('checkpoints', 'Checkpoint before each message', 'Lets you review and undo what an agent changed. Kept outside your project.'),
      { label: 'When an agent is stuck, too busy or at its limit', hint: 'Another agent takes over by itself. Your request, a summary of the work and your next messages then go to that agent and its company. You always see who took over.', control: <Select label="When an agent cannot go on" value={s.limitFallback ?? 'none'} onChange={(v) => set({ limitFallback: v === 'none' ? null : v })} options={[{ value: 'auto', label: 'Continue with any connected agent' }, { value: 'none', label: 'Stop and tell me' }, ...agents.filter((a) => a.installed).map((a) => ({ value: a.id, label: `Continue with ${a.name}` }))]} /> },
      ...(s.limitFallback ? [toggle('switchWhenSlow', 'Also when an agent is slow', 'Counts as stuck when nothing arrives for a while. A running command or a question to you does not count.')] : []),
      ...(s.limitFallback && s.switchWhenSlow ? [{ label: 'How long to wait', hint: 'Models on this computer get four times as long, because they may have to load first.', control: <Slider label="How long to wait" value={s.slowAfter} min={30} max={600} step={30} onChange={(v) => set({ slowAfter: v })} format={(v) => `${v} s`} /> }] : []),
      { label: 'Stay within Google\'s free limit', hint: 'Linkit counts the requests on your Google AI Studio key, warns at 50%, 85% and 90%, and stops at the limit. Turn this off once you have added balance.', control: <Switch label="Stay within Google's free limit" checked={s.freeLimit.on} onChange={(on) => set({ freeLimit: { ...s.freeLimit, on } })} /> },
      ...(s.freeLimit.on ? (['flash', 'lite'] as const).map((k) => ({ label: `Free requests a day, ${k === 'flash' ? 'each Flash model' : 'each Flash-Lite model'}`, hint: 'Google does not tell apps the limit. Yours is in AI Studio, under Rate Limit.', control: <Amount label={`Free requests a day, ${k === 'flash' ? 'Flash' : 'Flash-Lite'}`} value={s.freeLimit[k]} onSave={(n) => set({ freeLimit: { ...s.freeLimit, [k]: n } })} /> })) : []),
      ...agents.filter((a) => !a.custom && a.setup === 'program' && a.id !== 'ollama').map((a) => ({ label: `${a.name} location`, hint: a.executable ?? 'Not found', control: <Override id={a.id} name={a.name} /> }))
    ],
    Roles: [{ label: 'Roles for agents', hint: 'Choose one below the message box, and the agent is told how to work in that conversation.', control: <Roles />, stacked: true }],
    'Permission rules': [
      { label: 'Run without asking', hint: 'One command on each line. It also covers the same command with more words after it. Risky commands, such as deleting folders or pushing, always ask.', control: <Lines label="Run without asking" value={s.permissionRules.allow} placeholder={'npm run\nmake build'} onSave={(allow) => set({ permissionRules: { ...s.permissionRules, allow } })} />, stacked: true },
      { label: 'Never run', hint: 'Commands that contain these words are refused, whatever the conversation allows.', control: <Lines label="Never run" value={s.permissionRules.block} placeholder={'docker\nnpm install'} onSave={(block) => set({ permissionRules: { ...s.permissionRules, block } })} />, stacked: true },
      { label: 'Other folders agents may use', hint: 'Full paths, one on each line. Installed agents can then read and edit there as they do in the project.', control: <Lines label="Other folders" value={s.permissionRules.folders} placeholder="/Users/you/shared-library" onSave={(folders) => set({ permissionRules: { ...s.permissionRules, folders } })} />, stacked: true }
    ],
    Speaking: [{ label: 'Speech to text', hint: 'Runs on this computer. Sound is never stored or sent.', control: <SpeechModel />, stacked: true }],
    Memory: [
      toggle('automaticMemory', 'Remember everything automatically', 'Work, decisions and whole conversations are written as text files in a .linkit folder in each project.'),
      { label: 'Most memory to share per message', hint: 'In characters, about four to a token. A new conversation also gets a short summary of earlier work.', control: <Slider label="Memory budget" value={s.memoryBudget} min={1000} max={20_000} step={1000} onChange={(v) => set({ memoryBudget: v })} format={(v) => `${v / 1000}k`} /> },
      { label: 'Find memories by meaning', hint: 'Name an embedding model you have in Ollama, such as nomic-embed-text. Leave empty to match words only.', control: <TextSetting label="Embedding model" value={s.embeddingModel} placeholder="Words only" onSave={(v) => set({ embeddingModel: v })} /> }
    ],
    Editor: [
      { label: 'Font size', control: <Slider label="Editor font size" value={s.editorFontSize} min={10} max={24} step={1} onChange={(v) => set({ editorFontSize: v })} format={(v) => `${v} px`} /> },
      toggle('editorMinimap', 'Minimap'), toggle('editorWordWrap', 'Wrap long lines'), toggle('editorAutosave', 'Save automatically', 'One second after you stop typing.')
    ],
    Terminal: [
      { label: 'Font size', control: <Slider label="Terminal font size" value={s.terminalFontSize} min={10} max={22} step={0.5} onChange={(v) => set({ terminalFontSize: v })} format={(v) => `${v} px`} /> },
      { label: 'Shell', hint: 'Leave empty to use your system’s default.', control: <TextSetting label="Shell" value={s.terminalShell} placeholder={info?.platform === 'win32' ? 'powershell.exe' : '/bin/zsh'} onSave={(v) => set({ terminalShell: v })} /> }
    ],
    Privacy: [
      { label: 'Delete history automatically', hint: 'Applies to conversations, their copies in the project and activity, each time Linkit starts.', control: <Select label="Delete history" value={String(s.retentionDays)} onChange={(v) => set({ retentionDays: Number(v) })} options={[{ value: '0', label: 'Never' }, { value: '30', label: 'After 30 days' }, { value: '90', label: 'After 90 days' }, { value: '365', label: 'After a year' }]} /> },
      { label: 'Stored on this computer', control: <Privacy />, stacked: true }
    ],
    Shortcuts: COMMANDS.filter((c) => c.keys).map((c) => ({ label: c.title, control: <kbd className="font-sans text-text-2">{mod}{c.keys}</kbd> })),
    About: [{ label: 'Linkit AI', control: <div className="flex items-center gap-4"><Logo size={36} /><div><p className="font-semibold">Linkit AI {info?.version}</p><p className="text-text-2">Your agents. Your memory. Your machine.</p><p className="selectable mt-1 text-xs text-text-3">Electron {info?.electron}, Chromium {info?.chrome}, Node.js {info?.node}</p></div></div>, stacked: true }]
  }
  const q = query.trim().toLowerCase()
  const visible = useMemo(() => Object.entries(sections).map(([name, rows]) => [name, q ? rows.filter((r) => `${name} ${r.label} ${r.hint ?? ''}`.toLowerCase().includes(q)) : rows] as const).filter(([name, rows]) => (q ? rows.length > 0 : name === section)), [sections, q, section])
  return (
    <div className="flex h-full">
      <nav aria-label="Settings sections" className="w-52 shrink-0 space-y-0.5 overflow-y-auto border-r border-line p-3">
        <input aria-label="Search settings" className="field mb-2" placeholder="Search settings" value={query} onChange={(e) => setQuery(e.target.value)} />
        {Object.keys(sections).map((name) => <button key={name} type="button" className="row" data-active={!q && name === section} onClick={() => { setQuery(''); setSection(name) }}>{name}</button>)}
      </nav>
      <div className="min-w-0 flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto max-w-[680px]">
          {visible.length === 0 && <p className="text-text-2">No settings match “{query}”.</p>}
          {visible.map(([name, rows]) => (
            <section key={name} className="mb-8">
              <h1 className="mb-1 text-lg font-semibold">{name}</h1>
              <div className="divide-y divide-line">
                {rows.map((r) => <div key={r.label} className={cn('py-3.5', !r.stacked && 'flex items-center gap-6')}><div className={cn('min-w-0 flex-1', r.stacked && 'mb-3')}><p>{r.label}</p>{r.hint && <p className="selectable text-text-3 [overflow-wrap:anywhere]">{r.hint}</p>}</div>{r.control}</div>)}
              </div>
            </section>
          ))}
          {!q && section === 'Appearance' && <Button onClick={async () => { if (await confirm({ title: 'Reset all settings?', body: 'Every setting returns to its default. Projects, history, keys and added agents are kept.', action: 'Reset settings' })) api('settings:reset').then((settings) => useApp.setState({ settings })).catch(fail) }}>Reset all settings…</Button>}
        </div>
      </div>
    </div>
  )
}

function TextSetting({ value, onSave, label, placeholder }: { value: string; onSave: (v: string) => void; label: string; placeholder: string }) {
  const [draft, setDraft] = useState(value)
  return <input aria-label={label} className="field max-w-64 font-mono text-xs" placeholder={placeholder} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => { if (draft !== value) onSave(draft.trim()) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
}
function Lines({ value, onSave, label, placeholder }: { value: string[]; onSave: (v: string[]) => void; label: string; placeholder: string }) {
  const [draft, setDraft] = useState(value.join('\n'))
  const next = [...new Set(draft.split('\n').map((l) => l.trim()).filter(Boolean))]
  return <textarea aria-label={label} rows={Math.min(8, Math.max(3, next.length + 1))} className="field font-mono text-xs" placeholder={placeholder} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => { if (next.join('\n') !== value.join('\n')) onSave(next) }} />
}

function Roles() {
  const roles = useApp((s) => s.settings.roles)
  const [editing, setEditing] = useState<Role | null>(null)
  const confirm = useConfirm()
  const save = (next: Role[]): void => void useApp.getState().setSettings({ roles: next })
  return (
    <div>
      <ul className="divide-y divide-line rounded-lg border border-line">
        {roles.map((r) => (
          <li key={r.id} className="flex items-center gap-1 py-2 pr-2 pl-3">
            <div className="min-w-0 flex-1"><p>{r.name}{r.readOnly && <span className="ml-2 text-xs text-text-3">read only</span>}</p><p className="truncate text-xs text-text-3">{r.instructions}</p></div>
            <IconButton label={`Edit ${r.name}`} onClick={() => setEditing(r)}><Pencil size={13} /></IconButton>
            <IconButton label={`Delete ${r.name}`} onClick={async () => { if (await confirm({ title: `Delete the ${r.name} role?`, body: 'Conversations that use it carry on without a role.', action: 'Delete', danger: true })) save(roles.filter((x) => x.id !== r.id)) }}><Trash2 size={13} /></IconButton>
          </li>
        ))}
      </ul>
      <Button className="mt-3" onClick={() => setEditing({ id: crypto.randomUUID(), name: '', instructions: '', readOnly: false })}><Plus size={14} />Add role</Button>
      {editing && (
        <Dialog open onClose={() => setEditing(null)} title={roles.some((r) => r.id === editing.id) ? 'Edit role' : 'Add role'}>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); const role = { ...editing, name: editing.name.trim(), instructions: editing.instructions.trim() }; save(roles.some((r) => r.id === role.id) ? roles.map((r) => (r.id === role.id ? role : r)) : [...roles, role]); setEditing(null) }}>
            <input autoFocus aria-label="Name" className="field" placeholder="Name" maxLength={60} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            <textarea aria-label="Instructions" rows={6} className="field" placeholder="How should the agent work in this role?" value={editing.instructions} onChange={(e) => setEditing({ ...editing, instructions: e.target.value })} />
            <label className="flex items-center gap-2"><Switch label="Read only" checked={editing.readOnly} onChange={(readOnly) => setEditing({ ...editing, readOnly })} />Can only look, never change anything</label>
            <div className="flex justify-end gap-2"><Button onClick={() => setEditing(null)}>Cancel</Button><Button type="submit" variant="primary" disabled={!editing.name.trim() || !editing.instructions.trim()}>Save role</Button></div>
          </form>
        </Dialog>
      )}
    </div>
  )
}
function Override({ id, name }: { id: string; name: string }) {
  const overrides = useApp((s) => s.settings.executableOverrides)
  return <TextSetting label={`${name} location`} placeholder="Find automatically" value={overrides[id] ?? ''} onSave={(v) => {
    const { [id]: _old, ...rest } = overrides
    void useApp.getState().setSettings({ executableOverrides: v ? { ...rest, [id]: v } : rest })
  }} />
}

function Privacy() {
  const [stats, setStats] = useState<StorageStats | null>(null)
  const confirm = useConfirm()
  const load = (): void => void api('privacy:stats').then(setStats).catch(fail)
  useEffect(load, [])
  if (!stats) return <p className="text-text-3">Counting…</p>
  const clear = async (what: 'conversations' | 'memories' | 'attachments' | 'checkpoints', body: string): Promise<void> => {
    if (!(await confirm({ title: `Delete all ${what}?`, body: `${body} This covers every project and cannot be undone.`, action: 'Delete', danger: true }))) return
    try {
      await api('privacy:clear', what)
      if (what === 'conversations') location.reload()
      load()
    } catch (e) {
      fail(e)
    }
  }
  const rows: [string, string, () => void][] = [
    ['Conversations and activity', `${stats.conversations} conversations, ${stats.messages} messages, ${stats.events} events`, () => void clear('conversations', 'Messages, activity and undo history are removed, with the copies in each project’s .linkit folder.')],
    ['Project memories', String(stats.memories), () => void clear('memories', 'The memory files in each project are removed.')],
    ['Files you attached', bytes(stats.attachmentBytes), () => void clear('attachments', 'Images and documents disappear from past conversations.')],
    ['Undo checkpoints', bytes(stats.checkpointBytes), () => void clear('checkpoints', 'Past agent changes can no longer be reviewed or undone.')]
  ]
  return (
    <div>
      <div className="divide-y divide-line rounded-lg border border-line">{rows.map(([name, detail, run]) => <div key={name} className="flex items-center gap-4 px-3 py-2.5"><div className="flex-1"><p>{name}</p><p className="text-xs text-text-3 tabular-nums">{detail}</p></div><Button size="sm" variant="danger" onClick={run}>Delete…</Button></div>)}</div>
      <p className="selectable mt-3 text-text-2">Kept in {stats.dataDir}. Shared memory and a copy of each conversation are in the project’s own .linkit folder, which Git ignores. API keys are {stats.encryptionAvailable ? 'encrypted by your operating system' : 'not stored, because this system offers no secure storage'}.</p>
      <h2 className="mt-5 font-medium">What leaves this computer</h2>
      <p className="mt-1 text-text-2">Linkit has no servers and sends no analytics. When you send a message, the agent you chose receives your text, attached images and the text of attached documents, any handover note and the memories listed beside that message. It also reads project files as it works. Each agent passes that to its provider under your agreement with them.</p>
      <Button className="mt-4" onClick={() => void api('privacy:export').then((ok) => { if (ok) useApp.getState().notify('success', 'Export saved.') }).catch(fail)}>Export all data…</Button>
    </div>
  )
}
