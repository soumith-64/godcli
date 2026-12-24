import { spawn, type ChildProcess } from 'node:child_process'
import { statfs } from 'node:fs/promises'
import { homedir } from 'node:os'
import type { LocalState, Pull } from '@shared/types'
import { ollamaBase } from '../agents/direct/ollama'
import { shellEnv } from './exec'
import { hardware } from './hardware'
import { log } from './logger'
import { canInstallOllama, installOllama } from './ollama-setup'

const GB = 1e9
interface Line { status?: string; total?: number; completed?: number; digest?: string; error?: string }

const answers = (): Promise<boolean> => fetch(`${ollamaBase()}/api/version`, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false)

/** Whether Ollama is expected on this computer, and not on another one the person set up. */
const isHere = (): boolean => /\/\/(127\.0\.0\.1|localhost)(:|$)/.test(ollamaBase())

/** Runs Ollama when it is installed but not open, and downloads models through it. */
export class LocalModels {
  private server: ChildProcess | null = null
  private starting: Promise<boolean> | null = null
  private readonly pulls = new Map<string, { state: Pull; abort: AbortController }>()
  private installing: Promise<void> | null = null
  /** `program` finds Ollama on this computer. `ready` is told which model has just arrived, or null when one was deleted. */
  constructor(private readonly program: () => string | null, private readonly changed: (pulls: Pull[]) => void, private readonly ready: (model: string | null) => void) {}

  /** Starts Ollama for as long as this app is open. Someone else's server, on another computer, is left alone. */
  start(executable: string): Promise<boolean> {
    if (!isHere()) return Promise.resolve(false)
    this.starting ??= this.launch(executable).finally(() => (this.starting = null))
    return this.starting
  }
  private async launch(executable: string): Promise<boolean> {
    if (await answers()) return true
    const child = spawn(executable, ['serve'], { env: shellEnv(), stdio: 'ignore', windowsHide: true })
    let ended = false
    child.on('error', () => (ended = true))
    child.on('exit', () => (ended = true))
    // It ends at once when another copy is just starting, as after an installation. That one is then waited for.
    for (let i = 0; i < 80; i++) {
      await new Promise((r) => setTimeout(r, 250))
      if (!(await answers())) continue
      if (!ended) this.server = child
      log.info('ollama', ended ? 'Already started by itself' : 'Started, and will end with the app')
      return true
    }
    if (!ended) child.kill()
    return false
  }
  async state(executable: string | null): Promise<LocalState> {
    const disk = await statfs(homedir()).catch(() => null)
    return { hardware: await hardware(), canInstall: canInstallOllama && isHere(), free: disk ? Math.floor((disk.bavail * disk.bsize) / GB) : null, installed: executable !== null || (await answers()), pulls: this.list() }
  }
  list(): Pull[] {
    return [...this.pulls.values()].map((p) => p.state)
  }
  /** Begins a download. Its progress is what Ollama reports. */
  pull(model: string): void {
    const now = this.pulls.get(model)
    if (now && !now.state.error) return
    const entry = { state: { model, status: 'Starting', done: 0, total: 0, error: null } as Pull, abort: new AbortController() }
    this.pulls.set(model, entry)
    this.changed(this.list())
    void this.download(entry.state, entry.abort.signal).then(
      () => { this.pulls.delete(model); this.ready(model) },
      (error: Error) => {
        if (entry.abort.signal.aborted) this.pulls.delete(model)
        else entry.state = { ...entry.state, error: error.message.slice(0, 300) }
      }
    ).finally(() => this.changed(this.list()))
  }
  /** Sees to it that Ollama runs, and installs it first when it is missing. */
  private async prepare(state: Pull, signal: AbortSignal): Promise<void> {
    if (await answers()) return
    if (!this.program()) {
      if (!canInstallOllama || !isHere()) throw new Error('Install Ollama first. The Agents page shows how. Then choose the model again.')
      let told = 0
      this.installing ??= installOllama(signal, (status, done, total) => {
        const entries = [...this.pulls.values()].filter((p) => !p.state.error)
        for (const p of entries) Object.assign(p.state, { status, done, total })
        if (total && done < total && Date.now() - told < 300) return
        told = Date.now()
        this.changed(this.list())
      }).finally(() => (this.installing = null))
      await this.installing
    }
    Object.assign(state, { status: 'Starting Ollama', done: 0, total: 0 })
    this.changed(this.list())
    const executable = this.program()
    // Its own installer may already be starting it.
    if (!executable || !(await this.start(executable))) throw new Error('Ollama is installed but did not start. Open it once, then try again.')
  }
  private async download(state: Pull, signal: AbortSignal): Promise<void> {
    await this.prepare(state, signal)
    signal.throwIfAborted()
    const response = await fetch(`${ollamaBase()}/api/pull`, { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: state.model, stream: true }) })
    if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as Line).error ?? `Ollama answered with status ${response.status}`)
    const parts = new Map<string, { done: number; total: number }>()
    const decoder = new TextDecoder()
    let rest = ''
    let told = 0
    let finished = false
    const read = (text: string): void => {
      if (!text.trim()) return
      const line = JSON.parse(text) as Line
      if (line.error) throw new Error(line.error)
      if (line.digest && line.total) parts.set(line.digest, { done: line.completed ?? 0, total: line.total })
      state.status = line.digest ? 'Downloading' : 'Checking'
      state.done = [...parts.values()].reduce((n, p) => n + p.done, 0)
      state.total = [...parts.values()].reduce((n, p) => n + p.total, 0)
      finished = line.status === 'success'
    }
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n')
      rest = lines.pop()!
      lines.forEach(read)
      if (Date.now() - told > 300) {
        told = Date.now()
        this.changed(this.list())
      }
    }
    read(rest)
    if (!finished) throw new Error('The download stopped before it was finished. Start it again to carry on from there.')
  }
  cancel(model: string): void {
    const pull = this.pulls.get(model)
    if (pull?.state.error) {
      this.pulls.delete(model)
      this.changed(this.list())
    } else pull?.abort.abort()
  }
  async remove(model: string): Promise<void> {
    const response = await fetch(`${ollamaBase()}/api/delete`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model }) })
    if (!response.ok) throw new Error('Ollama could not delete this model')
    this.ready(null)
  }
  stop(): void {
    for (const p of this.pulls.values()) p.abort.abort()
    this.server?.kill()
  }
}
