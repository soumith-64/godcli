import { createHash } from 'node:crypto'
import { constants, existsSync } from 'node:fs'
import { cp, mkdir, readdir, readFile, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { DiffContent, FileChangeKind, RevertResult } from '@shared/types'
import type { CheckpointRow } from '../db/store'
import { run, shellEnv } from './exec'
import { IGNORED_DIRS, resolveInside } from './files'

const EXCLUDES = [...[...IGNORED_DIRS].map((d) => `${d}/`), '.env', '.env.*', '!.env.example', '*.pem', '*.key', '*.p12', '*.pfx', 'id_rsa*', 'id_ed25519*', '.npmrc', '.netrc', '.DS_Store']

export interface TreeChange {
  path: string
  kind: FileChangeKind
  additions: number
  deletions: number
}

/**
 * Snapshots a project into a private Git object store inside the app's data folder. The project's own
 * repository, index and hooks are never touched, and folders that are not repositories work too.
 */
export class Checkpoints {
  /** Git locks its files, so work on one store happens one step at a time even when several agents finish together. */
  private readonly queues = new Map<string, Promise<unknown>>()
  private readonly ready = new Set<string>()

  constructor(private readonly baseDir: string) {}

  private dir(projectId: string): string {
    return join(this.baseDir, projectId)
  }
  private async git(projectId: string, root: string, args: string[]): Promise<string> {
    const env: NodeJS.ProcessEnv = { ...shellEnv(), GIT_DIR: this.dir(projectId), GIT_WORK_TREE: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null', LC_ALL: 'C' }
    // Each working folder has its own index, so copies of a project never disturb one another.
    env.GIT_INDEX_FILE = join(this.dir(projectId), `index-${createHash('sha1').update(root).digest('hex').slice(0, 16)}`)
    const result = await run('git', args, { cwd: root, env, timeout: 120_000 })
    if (result.code !== 0) throw new Error(result.stderr.trim() || `git ${args[0]} failed`)
    return result.stdout
  }
  private async ensure(projectId: string, root: string): Promise<void> {
    const dir = this.dir(projectId)
    if (this.ready.has(projectId) && existsSync(join(dir, 'HEAD'))) return
    if (existsSync(join(dir, 'HEAD'))) {
      // An earlier version may have left out fewer files.
      await mkdir(join(dir, 'info'), { recursive: true })
      await writeFile(join(dir, 'info', 'exclude'), EXCLUDES.join('\n'))
      this.ready.add(projectId)
      return
    }
    await mkdir(dir, { recursive: true })
    await this.git(projectId, root, ['init', '-q'])
    for (const [key, value] of [['core.autocrlf', 'false'], ['core.safecrlf', 'false'], ['core.fsmonitor', 'false'], ['core.quotePath', 'false'], ['gc.auto', '0']]) {
      await this.git(projectId, root, ['config', key!, value!])
    }
    await mkdir(join(dir, 'info'), { recursive: true })
    await writeFile(join(dir, 'info', 'exclude'), EXCLUDES.join('\n'))
    // Store bytes exactly as they are on disk, whatever the project's attributes say.
    await writeFile(join(dir, 'info', 'attributes'), '* -text -filter -ident -working-tree-encoding\n')
    this.ready.add(projectId)
  }

  private queued<T>(projectId: string, work: () => Promise<T>): Promise<T> {
    const next = (this.queues.get(projectId) ?? Promise.resolve()).then(work, work)
    this.queues.set(projectId, next.catch(() => {}))
    return next
  }

  snapshot(projectId: string, root: string): Promise<string> {
    return this.queued(projectId, async () => {
      await this.ensure(projectId, root)
      await this.git(projectId, root, ['add', '-A', '--ignore-errors', '--', '.'])
      return (await this.git(projectId, root, ['write-tree'])).trim()
    })
  }

  /** Writes a snapshot into an empty folder, with the project's installed packages when it has any. */
  async copyTo(projectId: string, projectRoot: string, tree: string, target: string): Promise<void> {
    await mkdir(target, { recursive: true })
    await this.queued(projectId, async () => {
      await this.git(projectId, target, ['read-tree', tree])
      await this.git(projectId, target, ['checkout-index', '-a', '-f'])
    })
    const packages = join(projectRoot, 'node_modules')
    if (existsSync(packages)) {
      // On disks that support it this shares the data until either side changes, so it is quick and takes no space.
      await cp(packages, join(target, 'node_modules'), { recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE }).catch(() => {})
    }
  }

  /** A snapshot equal to `base` except that `paths` are taken from `from`. */
  graft(projectId: string, root: string, base: string, from: string, paths: string[]): Promise<string> {
    return this.queued(projectId, async () => {
      await this.git(projectId, root, ['read-tree', base])
      for (const path of paths) {
        const entry = /^(\d+) blob ([0-9a-f]+)\t/.exec(await this.git(projectId, root, ['ls-tree', from, '--', path]))
        await this.git(projectId, root, entry ? ['update-index', '--add', '--cacheinfo', entry[1]!, entry[2]!, path] : ['update-index', '--force-remove', '--', path])
      }
      return (await this.git(projectId, root, ['write-tree'])).trim()
    })
  }

  /**
   * Brings the changes between two snapshots into the project. A file the project has changed since `before` is
   * reported as a conflict; nothing is written while there are conflicts unless they are to be skipped.
   */
  async apply(projectId: string, root: string, before: string, after: string, skipConflicts: boolean): Promise<{ files: string[]; same: string[]; conflicts: string[]; written: boolean }> {
    const ready: { target: string; data: Buffer | null; path: string }[] = []
    const already: string[] = []
    const conflicts: string[] = []
    for (const change of await this.compare(projectId, root, before, after)) {
      const target = resolveInside(root, change.path)
      const [was, will, now] = await Promise.all([this.blob(projectId, before, change.path), this.blob(projectId, after, change.path), readFile(target).catch(() => null)])
      const same = (a: Buffer | null, b: Buffer | null): boolean => (a === null ? b === null : b !== null && a.equals(b))
      if (same(now, will)) already.push(change.path)
      else if (same(now, was)) ready.push({ target, data: will, path: change.path })
      else conflicts.push(change.path)
    }
    const written = conflicts.length === 0 || skipConflicts
    if (written) {
      for (const { target, data } of ready) {
        if (data) {
          await mkdir(dirname(target), { recursive: true })
          await writeFile(target, data)
        } else await unlink(target)
      }
    }
    return { files: ready.map((r) => r.path), same: already, conflicts, written }
  }

  async compare(projectId: string, root: string, before: string, after: string): Promise<TreeChange[]> {
    if (before === after) return []
    const args = ['diff-tree', '-r', '-z', '--no-renames']
    const counts = new Map<string, [number, number]>()
    for (const record of (await this.git(projectId, root, [...args, '--numstat', before, after])).split('\0')) {
      const [add, del, path] = record.split('\t')
      if (path) counts.set(path, [Number(add) || 0, Number(del) || 0])
    }
    const parts = (await this.git(projectId, root, [...args, '--name-status', before, after])).split('\0')
    const changes: TreeChange[] = []
    for (let i = 0; i + 1 < parts.length; i += 2) {
      const path = parts[i + 1]!
      const [additions, deletions] = counts.get(path) ?? [0, 0]
      changes.push({ path, kind: parts[i] === 'A' ? 'added' : parts[i] === 'D' ? 'deleted' : 'modified', additions, deletions })
    }
    return changes
  }

  private async blob(projectId: string, tree: string | null, path: string): Promise<Buffer | null> {
    if (!tree) return null
    const { execFile } = await import('node:child_process')
    return new Promise((done) => {
      execFile('git', ['--git-dir', this.dir(projectId), 'cat-file', 'blob', `${tree}:${path}`], { encoding: 'buffer', env: shellEnv(), maxBuffer: 64_000_000 }, (error, stdout) => done(error ? null : stdout))
    })
  }

  async diff(cp: CheckpointRow, path: string): Promise<DiffContent> {
    const [before, after] = await Promise.all([this.blob(cp.projectId, cp.beforeTree, path), this.blob(cp.projectId, cp.afterTree, path)])
    const binary = [before, after].some((b) => b?.subarray(0, 8000).includes(0))
    return { path, before: binary ? '' : (before?.toString('utf8') ?? ''), after: binary ? '' : (after?.toString('utf8') ?? ''), binary }
  }

  /** Puts one file back to its pre-turn state. Refuses when it changed after the turn, unless forced. */
  async revert(cp: CheckpointRow, root: string, path: string, kind: FileChangeKind, force: boolean): Promise<RevertResult> {
    const target = resolveInside(root, path)
    const [before, after] = await Promise.all([this.blob(cp.projectId, cp.beforeTree, path), this.blob(cp.projectId, cp.afterTree, path)])
    // A missing blob for a file that existed means the checkpoint is gone, not that the file was empty.
    if ((kind !== 'added' && !before) || (kind !== 'deleted' && !after)) return { ok: false, reason: 'unavailable' }
    const current = await readFile(target).catch(() => null)
    const unchanged = current === null ? after === null : after !== null && current.equals(after)
    if (!unchanged && !force) return { ok: false, reason: 'modified-since' }
    if (before) {
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, before)
    } else if (current) {
      await unlink(target)
    }
    return { ok: true }
  }

  async clear(projectId?: string): Promise<void> {
    await rm(projectId ? this.dir(projectId) : this.baseDir, { recursive: true, force: true })
  }
}

export async function folderSize(dir: string): Promise<number> {
  let total = 0
  const entries = await readdir(dir, { withFileTypes: true, recursive: true }).catch(() => [])
  for (const e of entries) if (e.isFile()) total += (await stat(join(e.parentPath, e.name)).catch(() => ({ size: 0 }))).size
  return total
}
