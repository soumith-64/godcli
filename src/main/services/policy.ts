import { isAbsolute, relative, resolve } from 'node:path'
import type { PermissionProfile, PermissionRules } from '@shared/types'
import { isSensitivePath } from './redact'

export interface ProposedAction {
  kind: 'read' | 'edit' | 'command' | 'network' | 'tool'
  command?: string
  paths?: string[]
}
export interface Verdict {
  action: 'allow' | 'ask' | 'deny'
  risk: 'normal' | 'high'
  reason?: string
}

const HIGH_RISK: [RegExp, string][] = [
  [/\brm\s+(-[a-z]*\s+)*-[a-z]*[rf]|\brm\s+.*--(recursive|force)|\brmdir\b.*\/s|\bRemove-Item\b.*-Recurse|\bdel\s+\/[sq]/i, 'Deletes files recursively or without asking'],
  [/\b(sudo|doas|su|runas)\b/i, 'Runs with elevated privileges'],
  [/\bgit\s+(?:-\S+\s+)*(push|reset\s+--hard|clean|checkout\s+(--|\.)|restore|branch\s+-D|rebase|filter-branch|stash\s+(drop|clear))/i, 'Can discard work or publish commits'],
  [/\b(npm|pnpm|yarn|cargo|gem|twine|docker)\s+(publish|push|upload)\b/i, 'Publishes something outside this computer'],
  [/\b(curl|wget|iwr|Invoke-WebRequest)\b[^|]*\|\s*(ba|z|da)?sh\b|\biex\b/i, 'Runs a script straight from the internet'],
  [/\b(mkfs|dd|shutdown|reboot|diskutil|fdisk)\b|(^|&&\s*)format\s+[a-z]:/i, 'Affects the whole computer'],
  [/\bchmod\s+(-R|777)|\bchown\s+-R/i, 'Changes permissions broadly'],
  [/\b(find)\b.*\s-(delete|exec)/i, 'Deletes or runs commands on many files'],
  [/>\s*\/(dev|etc|usr|bin|System)\b/i, 'Writes to a system location']
]

/** Commands the automatic profile may run unattended: tests, linters, builds and read-only inspection. */
const ROUTINE = [
  /^(npm|pnpm|yarn|bun)\s+(run\s+)?(test|lint|typecheck|build|check|format)(:[\w-]+)?(\s|$)/,
  /^(npx|pnpm exec|yarn)\s+(tsc|vitest|jest|eslint|oxlint|prettier|biome)(\s|$)/,
  /^(tsc|vitest|jest|eslint|oxlint|pytest|ruff|mypy|go (test|vet|build)|cargo (test|check|clippy|build)|swift (test|build))(\s|$)/,
  /^(ls|pwd|cat|head|tail|wc|grep|rg|which|echo|dir|type|tree)(\s|$)/,
  /^git (status|diff|log|show|branch --show-current|rev-parse|ls-files)(\s|$)/
]

/** Shell features that could hide a second command from the routine check. */
const UNSAFE_SYNTAX = /[;`<>\n$%]|(^|[^&])&([^&]|$)|(^|[^|])\|([^|]|$)/

/** Codex reports commands wrapped in a login shell, such as `/bin/zsh -lc 'npm test'`. Returns the command inside. */
export function unwrapShell(command: string): string {
  const match = /^(?:\/\S*\/)?(?:ba|z|da)?sh\s+-l?c\s+([\s\S]+)$/.exec(command.trim())
  if (!match) return command
  const inner = match[1]!
  const quote = inner[0]
  // Only unwrap when one pair of quotes covers everything; anything trickier stays as it is.
  if (quote === "'" || quote === '"') return inner.at(-1) === quote && inner.length > 1 && !inner.slice(1, -1).includes(quote) ? inner.slice(1, -1) : command
  return /\s/.test(inner) ? command : inner
}

export function commandRisk(command: string): { risk: 'normal' | 'high'; reason?: string } {
  for (const [pattern, reason] of HIGH_RISK) if (pattern.test(command)) return { risk: 'high', reason }
  return { risk: 'normal' }
}

export function isRoutineCommand(command: string): boolean {
  if (UNSAFE_SYNTAX.test(command) || commandRisk(command).risk === 'high') return false
  const parts = command.split(/&&|\|\|/).map((p) => p.trim())
  return parts.every((part) => {
    if (!ROUTINE.some((pattern) => pattern.test(part))) return false
    // Even read-only commands must stay inside the project and away from credentials.
    return part.split(/\s+/).slice(1).every((raw) => {
      // For `--flag=value`, the value is what may point somewhere.
      const arg = raw.replace(/["']/g, '').replace(/^--?[\w-]+=/, '')
      return !/^(~|\/|[A-Za-z]:)/.test(arg) && !arg.split(/[\\/]/).includes('..') && !isSensitivePath(arg) && !/^--?(output|ext-diff|exec|pre)\b/.test(raw)
    })
  })
}

export function isInside(root: string, path: string): boolean {
  const rel = relative(root, isAbsolute(path) ? path : resolve(root, path))
  return rel === '' || (!/^\.\.(\/|\\|$)/.test(rel) && !isAbsolute(rel))
}

const NO_RULES: PermissionRules = { allow: [], block: [], folders: [] }
const words = (text: string): string[] => text.trim().split(/\s+/).filter(Boolean)

/** The person's own rule must match whole words from the start, and every joined command must match one. */
export function isAllowedByRule(command: string, allow: string[]): boolean {
  if (allow.length === 0 || UNSAFE_SYNTAX.test(command)) return false
  return command.split(/&&|\|\|/).every((part) => {
    const have = words(part)
    return allow.some((rule) => {
      const want = words(rule)
      return want.length > 0 && want.every((w, i) => have[i] === w)
    })
  })
}
export function blockedByRule(command: string, block: string[]): string | undefined {
  const text = ` ${words(command.replace(/["'`;|&()]/g, ' ')).join(' ')} `
  return block.find((rule) => rule.trim() && text.includes(` ${words(rule).join(' ')} `))
}

export function evaluate(profile: PermissionProfile, action: ProposedAction, root: string, rules: PermissionRules = NO_RULES): Verdict {
  const paths = action.paths ?? []
  const outside = paths.find((p) => !isInside(root, p) && !rules.folders.some((f) => isAbsolute(p) && isInside(f, p)))
  const sensitive = paths.find(isSensitivePath)
  const gitInternals = action.kind === 'edit' && paths.some((p) => p.replace(/\\/g, '/').split('/').includes('.git'))

  if (action.kind === 'read') {
    if (outside) return { action: 'ask', risk: 'high', reason: `Outside the project: ${outside}` }
    if (sensitive) return { action: 'ask', risk: 'high', reason: `May contain credentials: ${sensitive}` }
    return { action: 'allow', risk: 'normal' }
  }
  if (profile === 'read-only') return { action: 'deny', risk: 'normal', reason: 'This conversation is read only' }

  if (action.kind === 'command') {
    const command = unwrapShell(action.command ?? '')
    const blocked = blockedByRule(command, rules.block)
    if (blocked) return { action: 'deny', risk: 'high', reason: `Your rules block “${blocked}”` }
    const { risk, reason } = commandRisk(command)
    if (risk === 'high') return { action: 'ask', risk, reason }
    if (profile === 'full') {
      const secret = command.split(/[\s"'=;|&<>()@,:]+/).find((w) => w && isSensitivePath(w))
      return secret ? { action: 'ask', risk: 'high', reason: `May read credentials: ${secret}` } : { action: 'allow', risk }
    }
    return { action: isAllowedByRule(command, rules.allow) || (profile === 'automatic' && isRoutineCommand(command)) ? 'allow' : 'ask', risk }
  }
  if (action.kind === 'network' && profile === 'full') return { action: 'allow', risk: 'normal' }
  if (action.kind === 'edit') {
    if (outside) return { action: 'ask', risk: 'high', reason: `Outside the project: ${outside}` }
    if (sensitive) return { action: 'ask', risk: 'high', reason: `May contain credentials: ${sensitive}` }
    if (gitInternals) return { action: 'ask', risk: 'high', reason: 'Changes Git internals' }
    // An edit whose target the provider did not name cannot be checked, so it is never automatic.
    return { action: (profile === 'automatic' || profile === 'full') && paths.length > 0 ? 'allow' : 'ask', risk: 'normal' }
  }
  return { action: 'ask', risk: 'normal' }
}
