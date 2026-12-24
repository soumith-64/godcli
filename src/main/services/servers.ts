import { randomUUID } from 'node:crypto'
import type { RunningProcess } from '@shared/types'
import { localUrl } from '@shared/preview'
import { spawnShell } from './exec'

interface Server {
  id: string
  conversationId: string
  root: string
  command: string
  output: string
  startedAt: number
  url: string | null
  stop(): void
}
const KEPT = 40_000

/** Commands an agent leaves running, such as a web server. They end with the app, or when the person ends them. */
export class Servers {
  private readonly running = new Map<string, Server>()
  constructor(private readonly onUrl: (conversationId: string, url: string) => void) {}

  /** Starts the command and returns what it printed first, once it has shown an address, ended, or had `wait` ms. */
  start(conversationId: string, root: string, command: string, wait = 8000): Promise<string> {
    const same = [...this.running.values()].find((s) => s.conversationId === conversationId && s.command === command && s.root === root)
    if (same) return Promise.resolve(`Already running${same.url ? ` at ${same.url}` : ''}. Its latest output:\n${same.output.slice(-8000)}`)
    const { child, stop } = spawnShell(root, command)
    const server: Server = { id: randomUUID(), conversationId, root, command, output: '', startedAt: Date.now(), url: null, stop }
    this.running.set(server.id, server)
    return new Promise((done, fail) => {
      const report = (state: string): void => done(`${server.output.slice(-8000).trim()}\n[${state}]`.trim())
      const timer = setTimeout(() => report('Still running in the background, with no address shown yet'), wait)
      const collect = (data: Buffer): void => {
        server.output = (server.output + data.toString()).slice(-KEPT)
        if (server.url) return
        server.url = localUrl(server.output)
        if (!server.url) return
        clearTimeout(timer)
        const { url } = server
        // The address is often printed just before the server answers.
        setTimeout(() => {
          if (this.running.has(server.id)) this.onUrl(conversationId, url)
          report(`Running in the background at ${url}. The app shows it to the user`)
        }, 300)
      }
      child.stdout.on('data', collect)
      child.stderr.on('data', collect)
      child.on('error', (error) => { clearTimeout(timer); this.running.delete(server.id); fail(error) })
      child.on('close', (code) => {
        clearTimeout(timer)
        this.running.delete(server.id)
        if (code === 0) report('The command ended')
        else fail(new Error(`${server.output.slice(-8000).trim()}\n[The command ended with exit code ${code}]`.trim()))
      })
    })
  }
  list(): (RunningProcess & { conversationId: string })[] {
    return [...this.running.values()].map((s) => ({ id: s.id, kind: 'server', title: s.command, agentId: null, conversationId: s.conversationId, busy: true, startedAt: s.startedAt, url: s.url }))
  }
  stop(id: string): void {
    this.running.get(id)?.stop()
  }
  stopFor(conversationId: string): void {
    for (const s of this.running.values()) if (s.conversationId === conversationId) s.stop()
  }
  stopAll(): void {
    for (const s of this.running.values()) s.stop()
  }
}
