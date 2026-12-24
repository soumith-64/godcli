import { readFile } from 'node:fs/promises'
import type { DiffContent, GitCommit, GitFile, GitStatus } from '@shared/types'
import { run, shellEnv, type ExecResult } from './exec'
import { resolveInside } from './files'

const env = (): NodeJS.ProcessEnv => ({ ...shellEnv(), GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' })

async function git(cwd: string, args: string[], options: { timeout?: number; input?: string } = {}): Promise<ExecResult> {
  return run('git', args, { cwd, env: env(), ...options })
}
async function must(cwd: string, args: string[], options: { timeout?: number; input?: string } = {}): Promise<string> {
  const result = await git(cwd, args, options)
  if (result.code !== 0) throw new Error((result.stderr || result.stdout).trim().split('\n').slice(0, 4).join('\n') || `git ${args[0]} failed`)
  return result.stdout
}

export function parseStatus(raw: string): Omit<GitStatus, 'available' | 'isRepo'> {
  const files: GitFile[] = []
  let branch: string | null = null
  let upstream: string | null = null
  let ahead = 0
  let behind = 0
  const records = raw.split('\0')
  for (let i = 0; i < records.length; i++) {
    const line = records[i]!
    if (line.startsWith('# branch.head ')) branch = line.slice(14)
    else if (line.startsWith('# branch.upstream ')) upstream = line.slice(18)
    else if (line.startsWith('# branch.ab ')) {
      const m = /\+(\d+) -(\d+)/.exec(line)
      ahead = Number(m?.[1] ?? 0)
      behind = Number(m?.[2] ?? 0)
    } else if (line.startsWith('1 ') || line.startsWith('2 ')) {
      const renamed = line.startsWith('2 ')
      const path = line.split(' ').slice(renamed ? 9 : 8).join(' ')
      const [x, y] = [line[2]!, line[3]!]
      if (x !== '.') files.push({ path, staged: true, code: x, conflicted: false })
      if (y !== '.') files.push({ path, staged: false, code: y, conflicted: false })
      if (renamed) i++ // The original path follows as its own record.
    } else if (line.startsWith('u ')) {
      files.push({ path: line.split(' ').slice(10).join(' '), staged: false, code: 'U', conflicted: true })
    } else if (line.startsWith('? ')) {
      files.push({ path: line.slice(2), staged: false, code: '?', conflicted: false })
    }
  }
  return { branch, upstream, ahead, behind, files }
}

export async function gitStatus(root: string): Promise<GitStatus> {
  const none = { branch: null, upstream: null, ahead: 0, behind: 0, files: [] }
  const result = await git(root, ['status', '--porcelain=v2', '--branch', '--untracked-files=all', '-z', '--', '.'])
  if (result.code === -1) return { available: false, isRepo: false, ...none }
  if (result.code !== 0) return { available: true, isRepo: false, ...none }
  const prefix = (await git(root, ['rev-parse', '--show-prefix'])).stdout.trim()
  const status = parseStatus(result.stdout)
  // Porcelain paths are relative to the repository, which can be a parent of the project folder.
  const files = status.files.filter((f) => f.path.startsWith(prefix)).map((f) => ({ ...f, path: f.path.slice(prefix.length) }))
  return { available: true, isRepo: true, ...status, files }
}

export async function gitStage(root: string, paths: string[], staged: boolean): Promise<void> {
  if (staged) {
    await must(root, ['add', '-A', '--', ...paths])
    return
  }
  const hasHead = (await git(root, ['rev-parse', '--verify', '-q', 'HEAD'])).code === 0
  await must(root, hasHead ? ['reset', '-q', 'HEAD', '--', ...paths] : ['rm', '--cached', '-r', '-q', '--', ...paths])
}
export async function gitCommit(root: string, message: string): Promise<void> {
  await must(root, ['commit', '-F', '-'], { input: message, timeout: 120_000 })
}
export async function gitLog(root: string): Promise<GitCommit[]> {
  const { code, stdout } = await git(root, ['log', '-n', '60', '--format=%H%x1f%s%x1f%an%x1f%ct', '--', '.'])
  if (code !== 0) return []
  return stdout.split('\n').filter(Boolean).map((line) => {
    const [hash = '', subject = '', author = '', date = '0'] = line.split('\x1f')
    return { hash, subject, author, date: Number(date) * 1000 }
  })
}
export async function gitBranches(root: string): Promise<string[]> {
  return (await must(root, ['branch', '--format=%(refname:short)', '--sort=-committerdate'])).split('\n').filter((b) => b && !b.startsWith('('))
}
export async function gitCheckout(root: string, branch: string, create: boolean): Promise<void> {
  if ((await git(root, ['check-ref-format', '--branch', branch])).code !== 0) throw new Error('That is not a valid branch name')
  await must(root, create ? ['switch', '-c', branch] : ['switch', branch])
}
export async function gitDiff(root: string, path: string, staged: boolean): Promise<DiffContent> {
  const target = resolveInside(root, path)
  const show = async (spec: string): Promise<string> => {
    const { code, stdout } = await git(root, ['show', spec])
    return code === 0 ? stdout : ''
  }
  const before = await show(staged ? `HEAD:./${path}` : `:./${path}`)
  const after = staged ? await show(`:./${path}`) : await readFile(target, 'utf8').catch(() => '')
  return { path, before, after, binary: before.includes('\0') || after.includes('\0') }
}
export async function gitSync(root: string, action: 'fetch' | 'pull' | 'push'): Promise<string> {
  const args = { fetch: ['fetch', '--prune'], pull: ['pull', '--ff-only'], push: ['push'] }[action]
  if (action === 'push') {
    const status = await gitStatus(root)
    if (!status.upstream && status.branch) args.push('-u', 'origin', status.branch)
  }
  const result = await git(root, args, { timeout: 180_000 })
  const output = `${result.stdout}${result.stderr}`.trim()
  if (result.code !== 0) throw new Error(output || `git ${action} failed`)
  return output || `${action} finished`
}
export async function gitInit(root: string): Promise<void> {
  await must(root, ['init'])
}
