import { mkdir, readdir, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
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
  constructor(private readonly baseDir: string) {}

  private dir(projectId: string): string {
    return join(this.baseDir, projectId)
  }
  private async git(projectId: string, root: string, args: string[]): Promise<string> {
    const env: NodeJS.ProcessEnv = { ...shellEnv(), GIT_DIR: this.dir(projectId), GIT_WORK_TREE: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null', LC_ALL: 'C' }
    delete env.GIT_INDEX_FILE
    const result = await run('git', args, { cwd: root, env, timeout: 120_000 })
    if (result.code !== 0) throw new Error(result.stderr.trim() || `git ${args[0]} failed`)
    return result.stdout
  }
  private async ensure(projectId: string, root: string): Promise<void> {
    const dir = this.dir(projectId)
    if (existsSync(join(dir, 'HEAD'))) return
    await mkdir(dir, { recursive: true })
    await this.git(projectId, root, ['init', '-q'])
    for (const [key, value] of [['core.autocrlf', 'false'], ['core.safecrlf', 'false'], ['core.fsmonitor', 'false'], ['core.quotePath', 'false'], ['gc.auto', '0']]) {
      await this.git(projectId, root, ['config', key!, value!])
    }
    await mkdir(join(dir, 'info'), { recursive: true })
    await writeFile(join(dir, 'info', 'exclude'), EXCLUDES.join('\n'))
    // Store bytes exactly as they are on disk, whatever the project's attributes say.
    await writeFile(join(dir, 'info', 'attributes'), '* -text -filter -ident -working-tree-encoding\n')
  }

  async snapshot(projectId: string, root: string): Promise<string> {
    await this.ensure(projectId, root)
    await this.git(projectId, root, ['add', '-A', '--ignore-errors', '--', '.'])
    return (await this.git(projectId, root, ['write-tree'])).trim()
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
    const { readFile } = await import('node:fs/promises')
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
