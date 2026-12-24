import { Brain, FolderOpen, HardDrive, ShieldCheck } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useState, type ReactNode } from 'react'
import type { AgentInfo, PermissionProfile } from '@shared/types'
import { cn } from '@/lib/utils'
import { useApp } from '@/state/app'
import { PERMISSIONS } from '@/components/Composer'
import { AgentGlyph, Logo, StateDot } from '@/components/marks'
import { Button, Select, Switch } from '@/components/ui'
import { KeyDialog } from './Agents'
import { ThemePicker } from './Settings'

export default function Onboarding() {
  const { settings: s, agents, project } = useApp()
  const { setSettings: set, pickProject } = useApp.getState()
  const [step, setStep] = useState(0)
  const [addingKey, setAddingKey] = useState<AgentInfo | null>(null)
  const installed = agents.filter((a) => a.installed)
  const finish = (page?: 'agents'): void => {
    void set({ onboarded: true })
    if (page) useApp.getState().openPage(page)
  }
  const steps: { title: string; text: string; body?: ReactNode }[] = [
    { title: 'Welcome to Linkit AI', text: 'One place for the coding agents you already use. They share a memory of each project, so you can switch between them without explaining everything again.' },
    {
      title: 'Make it yours', text: 'By default the interface takes on the colours of whichever agent you are using.',
      body: <div className="space-y-4"><ThemePicker /><div className="flex items-center gap-3"><Select label="Mode" value={s.colorMode} onChange={(v) => void set({ colorMode: v })} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }]} /><label className="flex items-center gap-2"><Switch label="Seasonal background" checked={s.environmentEffects} onChange={(v) => void set({ environmentEffects: v })} />Seasonal background</label></div></div>
    },
    {
      title: 'Choose your agents', text: installed.length ? 'Pick the one new conversations start with. You can add more on the Agents page at any time.' : 'Sign in with an account you have, for example in Claude Code or Codex. You can also start without paying: with a free key, for example from Google AI Studio, or with a model on this computer. Choose one below, or see them all on the Agents page.',
      body: <div role="radiogroup" aria-label="Default agent" className="space-y-1.5">{agents.map((a) => <button key={a.id} type="button" role="radio" aria-checked={s.defaultAgent === a.id} onClick={() => (a.installed ? void set({ defaultAgent: a.id }) : a.setup === 'key' ? setAddingKey(a) : finish('agents'))} className={cn('flex w-full items-center gap-3 rounded-lg border border-line px-3 py-2 text-left disabled:opacity-50', s.defaultAgent === a.id && a.installed && 'border-accent bg-primary/10')}><AgentGlyph id={a.id} size={24} /><span className="flex-1">{a.name}</span><span className="text-text-3">{!a.installed ? (a.setup === 'key' ? 'Add a key…' : 'Set up…') : a.auth === 'signed-out' ? 'Signed out' : a.version ? `Version ${a.version}` : 'Installed'}</span><StateDot state={a.installed ? 'idle' : 'offline'} /></button>)}</div>
    },
    {
      title: 'How much can agents do alone?', text: 'This is the starting point. You can change it in any conversation.',
      body: <div role="radiogroup" aria-label="Permissions" className="space-y-1.5">{(Object.keys(PERMISSIONS) as PermissionProfile[]).map((p) => <button key={p} type="button" role="radio" aria-checked={s.defaultPermission === p} onClick={() => void set({ defaultPermission: p })} className={cn('flex w-full items-center gap-3 rounded-lg border border-line px-3 py-2.5 text-left', s.defaultPermission === p && 'border-accent bg-primary/10')}><span className="text-accent-text">{PERMISSIONS[p].icon}</span><span className="flex-1"><span className="block font-medium">{PERMISSIONS[p].label}</span><span className="text-text-2">{PERMISSIONS[p].hint}</span></span></button>)}</div>
    },
    {
      title: 'Your work stays here', text: 'There is no account and no Linkit server.',
      body: <ul className="space-y-3">{([[<HardDrive size={16} key="a" />, 'Conversations and settings are stored on this computer, and memory in your project’s folder.'], [<Brain size={16} key="b" />, 'Relevant project memories go to the agent you message. You can see, edit or withhold any of them.'], [<ShieldCheck size={16} key="c" />, 'Agents send your messages and the files they read to their own providers.']] as const).map(([icon, text], i) => <li key={i} className="flex gap-3"><span className="mt-0.5 text-accent-text">{icon}</span>{text}</li>)}</ul>
    },
    { title: 'Open your first project', text: 'Pick any folder you work in. Linkit keeps what your agents learn in a .linkit folder inside it, which Git ignores.', body: <Button className="h-10 w-full" onClick={() => void pickProject()}><FolderOpen size={16} />{project ? `${project.name} is open. Choose another…` : 'Open folder…'}</Button> }
  ]
  const current = steps[step]!
  const last = step === steps.length - 1
  return (
    <div className="drag flex h-full items-center justify-center p-6">
      <main className="no-drag pane flex h-[min(540px,88vh)] w-[min(560px,94vw)] flex-col p-8">
        <Logo size={30} />
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={step} initial={{ opacity: 0, x: 14 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -14 }} transition={{ duration: 0.16 }} className="min-h-0 flex-1 overflow-y-auto px-0.5 pt-5">
            <h1 className="text-[22px] leading-7 font-semibold tracking-[-0.015em]">{current.title}</h1>
            <p className="mt-2 max-w-[52ch] text-base text-text-2">{current.text}</p>
            <div className="mt-5 pb-2">{current.body}</div>
          </motion.div>
        </AnimatePresence>
        <footer className="flex items-center gap-2 pt-5">
          <span className="flex-1 text-xs text-text-3 tabular-nums">{step + 1} of {steps.length}</span>
          {step === 0 ? <Button variant="ghost" onClick={() => finish()}>Skip setup</Button> : <Button onClick={() => setStep(step - 1)}>Back</Button>}
          <Button variant="primary" onClick={() => (last ? finish(installed.length ? undefined : 'agents') : setStep(step + 1))}>{last ? 'Finish' : 'Continue'}</Button>
        </footer>
      </main>
      {addingKey && <KeyDialog agent={addingKey} onClose={() => setAddingKey(null)} />}
    </div>
  )
}
