import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { basename } from 'node:path'
import * as pty from 'node-pty'
import type { RunningProcess, TerminalInfo } from '@shared/types'
import { shellEnv, which } from './exec'

export class Terminals {
  private readonly ptys = new Map<string, pty.IPty>()
  private readonly started = new Map<string, { title: string; at: number }>()

  constructor(private readonly onData: (id: string, data: string) => void, private readonly onExit: (id: string, code: number) => void) {}

  static defaultShell(): string {
    if (process.platform === 'win32') return which('pwsh') ?? which('powershell') ?? 'cmd.exe'
    return process.env.SHELL ?? (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash')
  }

  create(projectId: string | null, cwd: string | null, shell: string, cols: number, rows: number): TerminalInfo {
    const id = randomUUID()
    const file = shell || Terminals.defaultShell()
    const env = { ...shellEnv(), TERM_PROGRAM: 'NeuroDesk', COLORTERM: 'truecolor' } as Record<string, string>
    delete env.ELECTRON_RUN_AS_NODE
    const term = pty.spawn(file, process.platform === 'win32' ? [] : ['-l'], { name: 'xterm-256color', cwd: cwd ?? homedir(), cols, rows, env })
    const title = basename(file).replace(/\.exe$/i, '')
    this.ptys.set(id, term)
    this.started.set(id, { title, at: Date.now() })

    // Batch output so a noisy command does not flood IPC with tiny messages.
    let buffer = ''
    let timer: NodeJS.Timeout | null = null
    const flush = (): void => {
      timer = null
      if (buffer) this.onData(id, buffer)
      buffer = ''
    }
    term.onData((data) => {
      buffer += data
      if (buffer.length > 65_536) {
        if (timer) clearTimeout(timer)
        flush()
      } else timer ??= setTimeout(flush, 8)
    })
    term.onExit(({ exitCode }) => {
      if (timer) clearTimeout(timer)
      flush()
      if (this.ptys.delete(id)) this.onExit(id, exitCode)
    })
    return { id, title, projectId }
  }
  list(): RunningProcess[] {
    // The foreground program is what the terminal is really running, such as npm inside zsh.
    return [...this.ptys].map(([id, term]) => ({ id, kind: 'terminal', title: basename(term.process) || this.started.get(id)!.title, agentId: null, conversationId: null, busy: false, startedAt: this.started.get(id)!.at }))
  }
  write(id: string, data: string): void {
    this.ptys.get(id)?.write(data)
  }
  resize(id: string, cols: number, rows: number): void {
    if (cols > 0 && rows > 0) this.ptys.get(id)?.resize(cols, rows)
  }
  kill(id: string): void {
    const term = this.ptys.get(id)
    this.ptys.delete(id)
    term?.kill()
  }
  killAll(): void {
    for (const id of [...this.ptys.keys()]) this.kill(id)
  }
}
