import { createHash } from 'node:crypto'
import type { Memory } from '@shared/types'
import { ollamaBase } from '../agents/direct/ollama'
import type { Store } from '../db/store'
import { log } from './logger'
import type { ProjectMemory } from './project-memory'

/** Turns text into vectors with a local Ollama model, so ranking by meaning sends nothing off the computer. */
async function embed(model: string, input: string[], timeout: number): Promise<Float32Array[]> {
  const response = await fetch(`${ollamaBase()}/api/embed`, { method: 'POST', body: JSON.stringify({ model, input, truncate: true }), signal: AbortSignal.timeout(timeout) })
  const body = (await response.json()) as { embeddings?: number[][]; error?: string }
  if (!body.embeddings || body.embeddings.length !== input.length) throw new Error(body.error ?? `Ollama answered with status ${response.status}`)
  return body.embeddings.map((v) => Float32Array.from(v))
}

export function cosine(a: Float32Array, b: Float32Array): number {
  let dot = 0
  let x = 0
  let y = 0
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i]! * b[i]!
    x += a[i]! ** 2
    y += b[i]! ** 2
  }
  return x && y ? dot / Math.sqrt(x * y) : 0
}

/** Pinned memories first, then the rest by how well they match in meaning and in words. Words alone if Ollama does not answer. */
export async function rankMemories(store: Store, memory: ProjectMemory, projectId: string, prompt: string, model: string, limit = 12): Promise<Memory[]> {
  const byWords = memory.relevant(projectId, prompt, limit)
  if (!model) return byWords
  try {
    const all = memory.shareable(projectId)
    const text = (m: Memory): string => `${m.title}\n${m.content}`.slice(0, 4000)
    const key = (m: Memory): string => createHash('sha256').update(text(m)).digest('hex')
    const vectors = new Map<string, Float32Array>()
    for (const m of all) {
      const vector = store.memoryVector(key(m), model)
      if (vector) vectors.set(m.id, vector)
    }
    const missing = all.filter((m) => !vectors.has(m.id)).slice(0, 200)
    if (missing.length) {
      const made = await embed(model, missing.map(text), 20_000)
      for (const [i, m] of missing.entries()) {
        store.saveMemoryVector(key(m), model, made[i]!)
        vectors.set(m.id, made[i]!)
      }
    }
    const [query] = await embed(model, [prompt.slice(0, 4000)], 10_000)
    const byMeaning = all.filter((m) => !m.pinned && vectors.has(m.id)).map((m) => ({ memory: m, score: cosine(query!, vectors.get(m.id)!) }))
      .filter((m) => m.score > 0.3).toSorted((a, b) => b.score - a.score).slice(0, limit).map((m) => m.memory)
    // Reciprocal rank fusion: being high in either list counts, and being in both counts most.
    const pinned = byWords.filter((m) => m.pinned)
    const scores = new Map<string, { memory: Memory; score: number }>()
    for (const list of [byWords.filter((m) => !m.pinned), byMeaning]) {
      for (const [i, m] of list.entries()) scores.set(m.id, { memory: m, score: (scores.get(m.id)?.score ?? 0) + 1 / (30 + i) })
    }
    return [...pinned, ...[...scores.values()].toSorted((a, b) => b.score - a.score).slice(0, limit).map((s) => s.memory)]
  } catch (error) {
    log.warn('memory', `Ranking by meaning failed, so keywords were used: ${(error as Error).message}`)
    return byWords
  }
}
