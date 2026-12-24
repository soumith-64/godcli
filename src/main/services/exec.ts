import { execFile, spawn, type ChildProcessByStdio } from 'node:child_process'
import { accessSync, constants, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { Readable } from 'node:stream'

export interface ExecResult {
  code: number
  stdout: string
  stderr: string
}

const isWindows = process.platform === 'win32'
/** npm installs CLIs on Windows as .cmd shims, which only a shell can start. */
export const needsShell = (file: string): boolean => isWindows && /\.(cmd|bat)$/i.test(file)

/** Runs a program with fixed arguments and never rejects for a non-zero exit. */
export function run(file: string, args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv; timeout?: number; input?: string; maxBuffer?: number } = {}): Promise<ExecResult> {
  return new Promise((done) => {
    const shell = needsShell(file)
    const child = execFile(
      shell ? `"${file}"` : file, args,
      { cwd: options.cwd, env: options.env ?? shellEnv(), timeout: options.timeout ?? 20_000, maxBuffer: options.maxBuffer ?? 64_000_000, windowsHide: true, encoding: 'utf8', shell },
      (error, stdout, stderr) => {
        const code = error ? (typeof error.code === 'number' ? error.code : -1) : 0
        done({ code, stdout, stderr: stderr || (error && code === -1 ? error.message : '') })
      }
    )
    if (options.input !== undefined) child.stdin?.end(options.input)
  })
}

let cached: NodeJS.ProcessEnv | null = null
/** Runs a command line in a shell. `stop` also ends everything the command started. */
export function spawnShell(cwd: string, command: string): { child: ChildProcessByStdio<null, Readable, Readable>; stop(): void } {
  const child = spawn(command, { cwd, env: shellEnv(), shell: true, detached: !isWindows, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  return {
    child,
    stop() {
      if (!child.pid || child.exitCode !== null) return
      if (isWindows) spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true })
      else try { process.kill(-child.pid, 'SIGKILL') } catch { child.kill('SIGKILL') }
    }
  }
}

export const shellEnv = (): NodeJS.ProcessEnv => cached ?? process.env

const EXTRA_DIRS = isWindows
  ? [join(homedir(), 'AppData', 'Roaming', 'npm'), join(homedir(), '.local', 'bin')]
  : ['/opt/homebrew/bin', '/usr/local/bin', join(homedir(), '.local', 'bin'), join(homedir(), '.npm-global', 'bin'), join(homedir(), '.bun', 'bin'), join(homedir(), '.volta', 'bin'),
    // The ChatGPT app for Mac brings the whole Codex program with it. It comes last, so an installed Codex is used first.
    ...(process.platform === 'darwin' ? ['/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin'] : [])]

/**
 * Apps started from Finder or the Dock get a minimal PATH, so agents installed with Homebrew, npm or nvm
 * would look missing. Ask the login shell for its PATH once and add the usual install folders.
 */
export async function loadShellEnv(): Promise<void> {
  let path = process.env.PATH ?? ''
  if (!isWindows && process.env.SHELL) {
    const marker = '__LINKIT_PATH__'
    const found = await new Promise<string>((done) => {
      const child = spawn(process.env.SHELL!, ['-ilc', `printf '${marker}%s${marker}' "$PATH"`], { stdio: ['ignore', 'pipe', 'ignore'] })
      let out = ''
      const timer = setTimeout(() => child.kill('SIGKILL'), 4000)
      child.stdout.on('data', (d: Buffer) => (out += d.toString()))
      child.on('error', () => done(''))
      child.on('close', () => {
        clearTimeout(timer)
        done(out.split(marker)[1] ?? '')
      })
    })
    if (found) path = found
  }
  // Windows gives a program the PATH from when it was started. An installer may have added to it since.
  const added = isWindows ? (await run('reg', ['query', 'HKCU\\Environment', '/v', 'Path'], { env: process.env, timeout: 4000 })).stdout.match(/REG_(?:EXPAND_)?SZ\s+(.+)/)?.[1]?.trim().replace(/%(\w+)%/g, (all, name: string) => process.env[name] ?? all) : ''
  const dirs = [...new Set([...path.split(delimiter), ...(added ?? '').split(delimiter), ...EXTRA_DIRS].filter(Boolean))]
  cached = { ...process.env, PATH: dirs.join(delimiter) }
}

export function which(name: string): string | null {
  const names = isWindows ? [`${name}.exe`, `${name}.cmd`, `${name}.bat`] : [name]
  for (const dir of (shellEnv().PATH ?? '').split(delimiter)) {
    for (const n of names) {
      const file = join(dir, n)
      if (!existsSync(file)) continue
      try {
        accessSync(file, constants.X_OK)
        return file
      } catch {
        // Not executable; keep looking.
      }
    }
  }
  return null
}
