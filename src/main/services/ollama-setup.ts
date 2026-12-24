import { createWriteStream, existsSync } from 'node:fs'
import { access, constants, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { run } from './exec'
import { log } from './logger'

/** The same files and steps as Ollama's own install scripts, which it publishes at ollama.com/install.ps1 and install.sh. */
const FILES: Partial<Record<NodeJS.Platform, string>> = { win32: 'https://ollama.com/download/OllamaSetup.exe', darwin: 'https://ollama.com/download/Ollama-darwin.zip' }
export const canInstallOllama = process.platform in FILES
const NOT_GENUINE = 'The downloaded installer did not carry the signature it should, so it was deleted. Get Ollama from ollama.com instead.'

/** Stops the installation unless the program ends well. */
async function must(file: string, args: string[], timeout: number, problem: string): Promise<void> {
  const { code, stderr } = await run(file, args, { timeout })
  if (code === 0) return
  log.error('ollama', `${file} ended with ${code}: ${stderr.trim().slice(0, 500)}`)
  throw new Error(problem)
}
const FAILED = 'Ollama could not be installed. Get it from ollama.com, then choose the model again.'

async function windows(file: string): Promise<void> {
  const signed = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '$s = Get-AuthenticodeSignature -LiteralPath $env:NEURODESK_FILE; "$($s.Status)|$($s.SignerCertificate.Subject)"'], { env: { ...process.env, NEURODESK_FILE: file }, timeout: 120_000 })
  const [status, subject = ''] = signed.stdout.trim().split('|')
  if (status !== 'Valid' || !/(^|, )O=Ollama Inc\.(,|$)/.test(subject)) throw new Error(NOT_GENUINE)
  // Tells Ollama to start without opening its window.
  const marker = join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData/Local'), 'Ollama')
  await mkdir(marker, { recursive: true })
  await writeFile(join(marker, 'upgraded'), '')
  await must(file, ['/VERYSILENT', '/NORESTART', '/SUPPRESSMSGBOXES'], 10 * 60_000, FAILED)
}
async function mac(file: string, dir: string): Promise<void> {
  await must('/usr/bin/ditto', ['-x', '-k', file, dir], 5 * 60_000, FAILED)
  const app = join(dir, 'Ollama.app')
  // Both fail unless Apple knows the developer and nothing was changed since it was signed.
  await must('/usr/bin/codesign', ['--verify', '--deep', '--strict', app], 120_000, NOT_GENUINE)
  await must('/usr/sbin/spctl', ['--assess', '--type', 'execute', app], 120_000, NOT_GENUINE)
  const folder = await access('/Applications', constants.W_OK).then(() => '/Applications', () => join(homedir(), 'Applications'))
  await mkdir(folder, { recursive: true })
  const target = join(folder, 'Ollama.app')
  if (existsSync(target)) return
  await rename(app, target).catch(() => must('/usr/bin/ditto', [app, target], 5 * 60_000, FAILED))
}

/** Downloads Ollama from its makers, checks that it is genuine and installs it for this person. */
export async function installOllama(signal: AbortSignal, progress: (status: string, done: number, total: number) => void): Promise<void> {
  const url = FILES[process.platform]
  if (!url) throw new Error('Install Ollama from ollama.com first, then choose the model again.')
  const dir = await mkdtemp(join(tmpdir(), 'neurodesk-ollama-'))
  try {
    const response = await fetch(url, { signal })
    if (!response.ok || !response.body) throw new Error(`Ollama could not be downloaded. Its site answered with status ${response.status}.`)
    const total = Number(response.headers.get('content-length') ?? 0)
    const file = join(dir, process.platform === 'win32' ? 'OllamaSetup.exe' : 'Ollama.zip')
    let done = 0
    const source = Readable.fromWeb(response.body as import('node:stream/web').ReadableStream)
    source.on('data', (chunk: Buffer) => progress('Downloading Ollama, which runs the models', (done += chunk.length), total))
    await pipeline(source, createWriteStream(file), { signal })
    if (total && done !== total) throw new Error('The download of Ollama stopped before it was finished. Try again.')
    progress('Installing Ollama', 0, 0)
    await (process.platform === 'win32' ? windows(file) : mac(file, dir))
    log.info('ollama', 'Installed')
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
  }
}
