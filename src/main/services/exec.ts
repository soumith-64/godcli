import { execFile, spawn } from 'node:child_process'
import { accessSync, constants, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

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
export const shellEnv = (): NodeJS.ProcessEnv => cached ?? process.env

const EXTRA_DIRS = isWindows
  ? [join(homedir(), 'AppData', 'Roaming', 'npm'), join(homedir(), '.local', 'bin')]
  : ['/opt/homebrew/bin', '/usr/local/bin', join(homedir(), '.local', 'bin'), join(homedir(), '.npm-global', 'bin'), join(homedir(), '.bun', 'bin'), join(homedir(), '.volta', 'bin')]

/**
 * Apps started from Finder or the Dock get a minimal PATH, so agents installed with Homebrew, npm or nvm
 * would look missing. Ask the login shell for its PATH once and add the usual install folders.
 */
export async function loadShellEnv(): Promise<void> {
  let path = process.env.PATH ?? ''
  if (!isWindows && process.env.SHELL) {
    const marker = '__NEURODESK_PATH__'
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
  const dirs = [...new Set([...path.split(delimiter), ...EXTRA_DIRS].filter(Boolean))]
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
