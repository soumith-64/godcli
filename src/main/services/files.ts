import { constants, existsSync, realpathSync, watch, type FSWatcher } from 'node:fs'
import { copyFile, cp, mkdir, open, opendir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import type { FileContent, FileEntry, SaveResult, SearchHit } from '@shared/types'
import { isInside } from './policy'

export const IGNORED_DIRS = new Set([
  'node_modules', '.git', '.hg', '.svn', 'dist', 'build', 'out', 'release', 'coverage', '.next', '.nuxt', '.turbo',
  '.cache', '.venv', 'venv', '__pycache__', '.pytest_cache', 'target', 'Pods', 'DerivedData', '.gradle', '.idea', '.linkit', '.neurodesk'
])
const MAX_TEXT = 5_000_000
const MAX_IMAGE = 20_000_000
const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon', '.bmp': 'image/bmp'
}

const toPosix = (path: string): string => path.split(sep).join('/')

/**
 * Resolves a project-relative path and rejects anything that leaves the project, including through a symlink.
 * The deepest existing ancestor is resolved so that paths about to be created are checked too.
 */
export function resolveInside(root: string, path: string): string {
  if (path.includes('\0')) throw new Error('Invalid path')
  const target = resolve(root, path)
  if (!isInside(root, target)) throw new Error('That path is outside the project')
  let probe = target
  while (!existsSync(probe) && dirname(probe) !== probe) probe = dirname(probe)
  if (!isInside(realpathSync(root), realpathSync(probe))) throw new Error('That path is outside the project')
  return target
}

function requireChild(root: string, path: string): string {
  const target = resolveInside(root, path)
  if (target === resolve(root)) throw new Error('The project folder itself cannot be changed here')
  return target
}

export async function listDir(root: string, dir: string): Promise<FileEntry[]> {
  const entries = await readdir(resolveInside(root, dir), { withFileTypes: true })
  return entries
    .filter((e) => e.name !== '.git' && e.name !== '.DS_Store')
    .map((e) => ({ name: e.name, path: dir ? `${dir}/${e.name}` : e.name, isDir: e.isDirectory(), ignored: IGNORED_DIRS.has(e.name) }))
    .sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name, undefined, { numeric: true }))
}

export async function readProjectFile(root: string, path: string): Promise<FileContent> {
  const target = resolveInside(root, path)
  const info = await stat(target)
  if (!info.isFile()) throw new Error('Not a file')
  const base = { path, content: '', mtimeMs: info.mtimeMs, size: info.size }
  const mime = IMAGE_MIME[extname(path).toLowerCase()]
  if (mime && info.size <= MAX_IMAGE) {
    return { ...base, kind: 'image', dataUrl: `data:${mime};base64,${(await readFile(target)).toString('base64')}` }
  }
  if (info.size > MAX_TEXT) return { ...base, kind: 'too-large' }
  const buffer = await readFile(target)
  if (buffer.subarray(0, 8000).includes(0)) return { ...base, kind: 'binary' }
  return { ...base, kind: 'text', content: buffer.toString('utf8') }
}

export async function saveProjectFile(root: string, path: string, content: string, expectedMtime: number | null): Promise<SaveResult> {
  const target = requireChild(root, path)
  if (expectedMtime !== null && existsSync(target)) {
    const { mtimeMs } = await stat(target)
    if (mtimeMs !== expectedMtime) return { ok: false, reason: 'conflict', mtimeMs }
  }
  await writeFile(target, content)
  return { ok: true, mtimeMs: (await stat(target)).mtimeMs }
}

export async function createEntry(root: string, path: string, isDir: boolean): Promise<void> {
  const target = requireChild(root, path)
  if (existsSync(target)) throw new Error(`${basename(path)} already exists`)
  if (isDir) {
    await mkdir(target, { recursive: true })
    return
  }
  await mkdir(dirname(target), { recursive: true })
  await (await open(target, 'wx')).close()
}

export async function renameEntry(root: string, from: string, to: string): Promise<void> {
  const source = requireChild(root, from)
  const target = requireChild(root, to)
  // A case-only rename reports the target as existing on case-insensitive disks.
  if (existsSync(target) && source.toLowerCase() !== target.toLowerCase()) throw new Error(`${basename(to)} already exists`)
  await mkdir(dirname(target), { recursive: true })
  await rename(source, target)
}

export async function duplicateEntry(root: string, path: string): Promise<string> {
  const source = requireChild(root, path)
  const ext = extname(path)
  const stem = ext ? path.slice(0, -ext.length) : path
  let copy = `${stem} copy${ext}`
  for (let n = 2; existsSync(resolve(root, copy)); n++) copy = `${stem} copy ${n}${ext}`
  const target = requireChild(root, copy)
  if ((await stat(source)).isDirectory()) await cp(source, target, { recursive: true, errorOnExist: true, force: false })
  else await copyFile(source, target, constants.COPYFILE_EXCL)
  return copy
}

async function* walk(root: string, signal: { count: number }, limit: number, from = ''): AsyncGenerator<string> {
  const queue = [from]
  while (queue.length > 0) {
    const dir = queue.shift()!
    let entries
    try {
      entries = await readdir(join(root, dir), { withFileTypes: true })
    } catch {
      continue
    }
    for (const e of entries) {
      const path = dir ? `${dir}/${e.name}` : e.name
      if (e.isDirectory()) {
        if (!IGNORED_DIRS.has(e.name)) queue.push(path)
      } else if (e.isFile()) {
        if (signal.count++ >= limit) return
        yield path
      }
    }
  }
}

export async function indexFiles(root: string, limit = 20_000): Promise<string[]> {
  const files: string[] = []
  for await (const file of walk(root, { count: 0 }, limit)) files.push(file)
  return files
}

export async function searchFiles(root: string, query: string, limit = 300, folder = ''): Promise<SearchHit[]> {
  const needle = query.toLowerCase()
  const hits: SearchHit[] = []
  if (!needle) return hits
  const inFile = async (path: string): Promise<SearchHit[]> => {
    try {
      const target = join(root, path)
      if ((await stat(target)).size > 1_000_000) return []
      const buffer = await readFile(target)
      if (buffer.subarray(0, 8000).includes(0)) return []
      const text = buffer.toString('utf8')
      if (!text.toLowerCase().includes(needle)) return []
      return text.split('\n').flatMap((line, i) => (line.toLowerCase().includes(needle) ? [{ path, line: i + 1, preview: line.trim().slice(0, 240) }] : [])).slice(0, limit)
    } catch {
      // The file vanished or is unreadable; skip it.
      return []
    }
  }
  // Several files at a time, because most of the time goes on waiting for the disk.
  let group: string[] = []
  const readGroup = async (): Promise<void> => {
    hits.push(...(await Promise.all(group.map(inFile))).flat())
    group = []
  }
  for await (const path of walk(root, { count: 0 }, 20_000, folder)) {
    if (group.push(path) < 32) continue
    await readGroup()
    if (hits.length >= limit) return hits.slice(0, limit)
  }
  await readGroup()
  return hits.slice(0, limit)
}

/**
 * macOS asks the person before an app may open Downloads, Documents or the Desktop, and the call waits for the answer.
 * Asked for here first, without blocking, because everything else about a project would stop the whole app until then.
 */
export async function askForFolder(root: string, waiting: () => void, open: (path: string) => Promise<{ close(): Promise<void> }> = opendir, patience = 1500): Promise<void> {
  const timer = setTimeout(waiting, patience)
  try {
    await (await open(root)).close()
  } catch (error) {
    if (!['EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
    throw new Error(process.platform === 'darwin'
      ? `macOS does not let Linkit AI open “${basename(root)}”. Allow it in System Settings, under Privacy & Security, Files and Folders, then open the project again.`
      : `This account may not open the folder “${basename(root)}”.`, { cause: error })
  } finally {
    clearTimeout(timer)
  }
}

/** Watches one project at a time and reports changes in debounced batches. */
export class ProjectWatcher {
  private watcher: FSWatcher | null = null
  private timer: NodeJS.Timeout | null = null
  private pending = new Set<string>()

  constructor(private readonly onChange: (projectId: string, paths: string[]) => void) {}

  start(projectId: string, root: string): void {
    this.stop()
    this.watcher = watch(root, { recursive: true }, (_event, file) => {
      if (!file) return
      const path = toPosix(relative(root, resolve(root, file.toString())))
      if (path.split('/').some((part) => IGNORED_DIRS.has(part)) && !/^(\.git\/(HEAD|index)|\.linkit\/(MEMORY|ARCHIVE)\.md)$/.test(path)) return
      this.pending.add(path)
      this.timer ??= setTimeout(() => {
        this.timer = null
        const paths = [...this.pending]
        this.pending.clear()
        this.onChange(projectId, paths)
      }, 200)
    })
    this.watcher.on('error', () => this.stop())
  }
  stop(): void {
    this.watcher?.close()
    this.watcher = null
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.pending.clear()
  }
}
