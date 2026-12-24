import { readdir, readFile } from 'node:fs/promises'
import { cpus, totalmem } from 'node:os'
import type { Hardware } from '@shared/local-models'
import { run } from './exec'

const GIB = 2 ** 30
type Card = NonNullable<Hardware['graphics']>
const largest = (cards: Card[]): Card | null => cards.filter((c) => c.memory >= 1).toSorted((a, b) => b.memory - a.memory)[0] ?? null

/** Lines such as "NVIDIA GeForce RTX 4070, 12282", with the memory in MiB. */
export const readNvidia = (text: string): Card[] => text.split('\n').flatMap((line) => {
  const found = /^(.+),\s*(\d+)\s*$/.exec(line.trim())
  return found ? [{ name: found[1]!, memory: Math.round(Number(found[2]) / 1024) }] : []
})
/** Lines such as "AMD Radeon RX 7800 XT|17163091968", with the memory in bytes. */
export const readWindows = (text: string): Card[] => text.split('\n').flatMap((line) => {
  const [name, bytes] = line.trim().split('|')
  return name && Number(bytes) > 0 ? [{ name, memory: Math.round(Number(bytes) / GIB) }] : []
})
// Windows' own list stops counting at 4 GB; the driver's entry in the registry does not.
const WINDOWS = "Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' -ErrorAction SilentlyContinue | Where-Object { $_.'HardwareInformation.qwMemorySize' } | ForEach-Object { \"$($_.DriverDesc)|$($_.'HardwareInformation.qwMemorySize')\" }"

async function graphics(): Promise<Card | null> {
  const text = async (file: string, args: string[]): Promise<string> => run(file, args, { timeout: 8000 }).then((r) => r.stdout, () => '')
  const nvidia = largest(readNvidia(await text('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'])))
  if (nvidia) return nvidia
  if (process.platform === 'win32') return largest(readWindows(await text('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WINDOWS])))
  if (process.platform !== 'linux') return null
  const cards: Card[] = []
  for (const card of (await readdir('/sys/class/drm').catch(() => [])).filter((n) => /^card\d+$/.test(n))) {
    const bytes = Number(await readFile(`/sys/class/drm/${card}/device/mem_info_vram_total`, 'utf8').catch(() => 0))
    if (bytes) cards.push({ name: 'AMD graphics', memory: Math.round(bytes / GIB) })
  }
  return largest(cards)
}
let known: Promise<Hardware> | null = null
/** Looked up once, on this computer only. Nothing about it is ever sent anywhere. */
export function hardware(): Promise<Hardware> {
  known ??= (async () => {
    const shared = process.platform === 'darwin' && process.arch === 'arm64'
    return { memory: Math.round(totalmem() / GIB), chip: cpus()[0]?.model.replace(/\s+/g, ' ').trim() ?? '', graphics: shared ? null : await graphics(), shared }
  })()
  return known
}
