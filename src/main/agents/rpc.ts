import { spawn, type ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'
import { needsShell } from '../services/exec'

type Json = Record<string, unknown>
export type RequestHandler = (method: string, params: Json) => Promise<unknown>

export class RpcError extends Error {
  constructor(message: string, readonly code: number, readonly data?: unknown) {
    super(message)
  }
}

/** Newline-delimited JSON-RPC 2.0 over a child process's stdin and stdout, in both directions. */
export class RpcProcess {
  private readonly child: ChildProcess
  private readonly pending = new Map<number, { resolve: (value: never) => void; reject: (error: Error) => void }>()
  private nextId = 1
  private stderrTail = ''
  private ended = false
  onNotification: (method: string, params: Json) => void = () => {}
  onRequest: RequestHandler = async (method) => {
    throw new RpcError(`Unsupported request: ${method}`, -32601)
  }
  onExit: (reason: string) => void = () => {}

  constructor(file: string, args: string[], options: { cwd?: string; env: NodeJS.ProcessEnv; log: (line: string) => void }) {
    const shell = needsShell(file)
    this.child = spawn(shell ? `"${file}"` : file, args, { cwd: options.cwd, env: options.env, stdio: 'pipe', windowsHide: true, shell })
    createInterface({ input: this.child.stdout! }).on('line', (line) => this.receive(line, options.log))
    this.child.stderr!.on('data', (data: Buffer) => {
      const text = data.toString()
      this.stderrTail = (this.stderrTail + text).slice(-2000)
      options.log(text.trimEnd())
    })
    this.child.stdin!.on('error', () => {}) // Reported through exit instead.
    this.child.on('error', (error) => this.finish(error.message))
    this.child.on('exit', (code, signal) => this.finish(`The agent process ended (${signal ?? `code ${code}`})${this.lastProblem()}`))
  }

  request<T>(method: string, params: Json, timeoutMs?: number): Promise<T> {
    if (this.ended) return Promise.reject(new Error('The agent process is not running'))
    const id = this.nextId++
    return new Promise<T>((resolve, reject) => {
      const timer = timeoutMs
        ? setTimeout(() => {
            this.pending.delete(id)
            reject(new Error(`The agent did not answer ${method} within ${Math.round(timeoutMs / 1000)} seconds`))
          }, timeoutMs)
        : null
      this.pending.set(id, {
        resolve: (value) => { if (timer) clearTimeout(timer); resolve(value) },
        reject: (error) => { if (timer) clearTimeout(timer); reject(error) }
      })
      this.send({ id, method, params })
    })
  }
  notify(method: string, params?: Json): void {
    this.send(params ? { method, params } : { method })
  }
  close(): void {
    if (this.ended) return
    this.child.stdin!.end()
    this.child.kill()
    const child = this.child
    setTimeout(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL') }, 2000).unref()
  }

  private send(message: Json): void {
    if (!this.ended) this.child.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
  }
  private receive(line: string, log: (line: string) => void): void {
    let message: Json
    try {
      message = JSON.parse(line) as Json
    } catch {
      if (line.trim()) log(line)
      return
    }
    if (typeof message.method === 'string') {
      const params = (message.params ?? {}) as Json
      if (message.id === undefined) {
        this.onNotification(message.method, params)
        return
      }
      const id = message.id
      this.onRequest(message.method, params).then(
        (result) => this.send({ id, result: result ?? {} }),
        (error: Error) => this.send({ id, error: { code: error instanceof RpcError ? error.code : -32603, message: error.message } })
      )
      return
    }
    const waiting = this.pending.get(message.id as number)
    if (!waiting) return
    this.pending.delete(message.id as number)
    const error = message.error as { message: string; code: number; data?: unknown } | undefined
    if (error) waiting.reject(new RpcError(error.message, error.code, error.data))
    else waiting.resolve(message.result as never)
  }
  /** The most useful line the program printed before it ended. */
  private lastProblem(): string {
    const lines = this.stderrTail.trim().split('\n').filter(Boolean)
    const line = lines.findLast((l) => /error|not |fail/i.test(l)) ?? lines.at(-1)
    return line ? `: ${line.trim()}` : ''
  }
  private finish(reason: string): void {
    if (this.ended) return
    this.ended = true
    for (const { reject } of this.pending.values()) reject(new Error(reason))
    this.pending.clear()
    this.onExit(reason)
  }
}
