import type { AgentInfo } from '@shared/types'
import { openTerminal } from '@/components/Bottom'
import { useApp } from '@/state/app'
import { api, errorText } from './api'

const fail = (e: unknown): void => useApp.getState().notify('error', errorText(e))
/** Agents being installed whose sign-in should open as soon as they are there. */
const next = new Set<string>()

/** Opens the company's own sign-in. The agent connects by itself afterwards. */
export async function signIn(a: AgentInfo): Promise<void> {
  try {
    const { url, command } = await api('agents:login', a.id)
    if (url) useApp.getState().notify('info', `Finish signing in in your browser. ${a.name} then connects by itself.`)
    else if (command) await openTerminal(command, true)
    await api('agents:expect', a.id)
  } catch (e) {
    fail(e)
  }
}

/** The company's own installer runs in the terminal, where the person can see what it does. */
export async function install(a: AgentInfo): Promise<void> {
  try {
    if (a.installHelp.command) await openTerminal(a.installHelp.command, true)
    else await api('app:openExternal', a.installHelp.url)
    if (a.loginCommand) next.add(a.id)
    await api('agents:expect', a.id)
  } catch (e) {
    next.delete(a.id)
    fail(e)
  }
}

useApp.subscribe((s, before) => {
  if (s.agents === before.agents || next.size === 0) return
  for (const a of s.agents) {
    if (!next.has(a.id) || !a.installed) continue
    if (a.connected || a.auth === 'signed-in') next.delete(a.id)
    else if (a.auth === 'signed-out') {
      next.delete(a.id)
      void signIn(a)
    }
  }
})
