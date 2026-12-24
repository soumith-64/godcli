import { spawn, type ChildProcess } from 'node:child_process'
import { statfs } from 'node:fs/promises'
import { homedir, totalmem } from 'node:os'
import type { LocalState, Pull } from '@shared/types'
import { ollamaBase } from '../agents/direct/ollama'
import { shellEnv } from './exec'
import { log } from './logger'

const GB = 1e9
interface Line { status?: string; total?: number; completed?: number; digest?: string; error?: string }

const answers = (): Promise<boolean> => fetch(`${ollamaBase()}/api/version`, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false)

/** Runs Ollama when it is installed but not open, and downloads models through it. */
export class LocalModels {
  private server: ChildProcess | null = null
  private starting: Promise<boolean> | null = null
  private readonly pulls = new Map<string, { state: Pull; abort: AbortController }>()
  constructor(private readonly changed: (pulls: Pull[]) => void, private readonly ready: () => void) {}

  /** Starts Ollama for as long as this app is open. Someone else's server, on another computer, is left alone. */
  start(executable: string): Promise<boolean> {
    if (!/\/\/(127\.0\.0\.1|localhost)(:|$)/.test(ollamaBase())) return Promise.resolve(false)
    this.starting ??= this.launch(executable).finally(() => (this.starting = null))
    return this.starting
  }
  private async launch(executable: string): Promise<boolean> {
    if (await answers()) return true
    const child = spawn(executable, ['serve'], { env: shellEnv(), stdio: 'ignore', windowsHide: true })
    let ended = false
    child.on('error', () => (ended = true))
    child.on('exit', () => (ended = true))
    for (let i = 0; i < 40 && !ended; i++) {
      await new Promise((r) => setTimeout(r, 250))
      if (!(await answers())) continue
      this.server = child
      log.info('ollama', 'Started, and will end with the app')
      return true
    }
    if (!ended) child.kill()
    return false
  }
  async state(executable: string | null): Promise<LocalState> {
    const disk = await statfs(homedir()).catch(() => null)
    return { memory: Math.round(totalmem() / 2 ** 30), free: disk ? Math.floor((disk.bavail * disk.bsize) / GB) : null, installed: executable !== null || (await answers()), pulls: this.list() }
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
      () => { this.pulls.delete(model); this.ready() },
      (error: Error) => {
        if (entry.abort.signal.aborted) this.pulls.delete(model)
        else entry.state = { ...entry.state, error: error.message.slice(0, 300) }
      }
    ).finally(() => this.changed(this.list()))
  }
  private async download(state: Pull, signal: AbortSignal): Promise<void> {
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
    this.ready()
  }
  stop(): void {
    for (const p of this.pulls.values()) p.abort.abort()
    this.server?.kill()
  }
}
