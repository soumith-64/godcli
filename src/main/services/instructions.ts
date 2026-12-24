import { readFile, stat } from 'node:fs/promises'
import type { Memory, MemoryCategory, MemoryInput } from '@shared/types'
import { resolveInside } from './files'
import { newMemory, type ProjectMemory } from './project-memory'
import { redact } from './redact'

/** Files other tools use to tell agents about a project. */
const SOURCES = ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.github/copilot-instructions.md', '.cursorrules']

const CATEGORY: [RegExp, MemoryCategory][] = [
  [/architect|structure|layout|overview of the code/i, 'architecture'], [/stack|technolog|dependenc/i, 'stack'], [/database|schema|migration/i, 'database'],
  [/deploy|release|publish/i, 'deployment'], [/design|style guide|brand/i, 'design'], [/overview|about|introduction/i, 'overview'], [/require/i, 'requirements']
]

/** One memory for each second-level section, so that only the relevant parts are shared with an agent. */
export function sections(file: string, text: string): MemoryInput[] {
  const found: MemoryInput[] = []
  let heading = ''
  let lines: string[] = []
  let fenced = false
  const close = (): void => {
    const content = lines.join('\n').trim()
    lines = []
    if (content.length < 20) return
    const title = `${file}: ${heading || 'introduction'}`.slice(0, 300)
    found.push({ category: CATEGORY.find(([p]) => p.test(heading))?.[1] ?? 'conventions', title, content: redact(content.slice(0, 8000)) })
  }
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced
    const match = fenced ? null : /^#{1,2}\s+(.+?)\s*#*$/.exec(line)
    if (match) {
      close()
      heading = match[1]!
    } else lines.push(line)
  }
  close()
  return found
}

/** Reads the project's instruction files into memory. Importing again updates what is there. */
export async function importInstructions(memory: ProjectMemory, projectId: string, root: string): Promise<{ files: string[]; added: number; updated: number }> {
  const files: string[] = []
  const inputs: MemoryInput[] = []
  for (const file of SOURCES) {
    const target = resolveInside(root, file)
    const info = await stat(target).catch(() => null)
    if (!info?.isFile() || info.size > 500_000) continue
    const found = sections(file, await readFile(target, 'utf8'))
    if (found.length) files.push(file)
    inputs.push(...found)
  }
  let added = 0
  let updated = 0
  memory.edit(projectId, (all) => {
    const existing = new Map(all.filter((m) => m.source === 'import').map((m) => [m.title, m]))
    for (const input of inputs) {
      const fresh = newMemory(projectId, input, 'import')
      const old = existing.get(fresh.title)
      if (!old) {
        all.push(fresh)
        added++
      } else if (old.content !== fresh.content) {
        Object.assign(old, { content: fresh.content, updatedAt: fresh.updatedAt })
        updated++
      }
    }
  })
  return { files, added, updated }
}

const tokens = (text: string): Set<string> => new Set(text.toLowerCase().match(/[\p{L}\p{N}_]{3,}/gu) ?? [])

/** Existing memories that say much the same thing, most alike first. */
export function similarMemories(memories: Memory[], input: Pick<MemoryInput, 'title' | 'content'>, threshold = 0.55): Memory[] {
  const mine = tokens(`${input.title} ${input.content}`)
  if (mine.size < 3) return []
  return memories.map((memory) => {
    const theirs = tokens(`${memory.title} ${memory.content}`)
    const shared = [...mine].filter((t) => theirs.has(t)).length
    return { memory, score: shared / (mine.size + theirs.size - shared) }
  }).filter((m) => m.score >= threshold).toSorted((a, b) => b.score - a.score).map((m) => m.memory)
}
