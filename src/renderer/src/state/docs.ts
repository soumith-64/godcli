import { create } from 'zustand'
import type { FileContent } from '@shared/types'
import { api, errorText } from '@/lib/api'

export interface Doc {
  path: string
  kind: FileContent['kind'] | 'loading' | 'error'
  /** Last content known to be on disk. */
  saved: string
  value: string
  mtimeMs: number | null
  dataUrl?: string
  error?: string
  /** The file changed on disk while there were unsaved edits here. */
  conflict: boolean
}
interface DocsState {
  projectId: string | null
  docs: Record<string, Doc>
  /** Consumed by the editor when it shows the file. */
  reveal: { path: string; line: number } | null
  load(projectId: string, path: string): Promise<void>
  edit(path: string, value: string): void
  save(path: string, force?: boolean): Promise<boolean>
  close(path: string): void
  reset(): void
  dirtyPaths(): string[]
  revealLine(path: string, line: number): void
  externalChange(paths: string[]): void
}

const blank = { saved: '', value: '', mtimeMs: null, conflict: false }

export const useDocs = create<DocsState>()((set, get) => {
  const patch = (path: string, change: Partial<Doc>): void => {
    const doc = get().docs[path]
    if (doc) set({ docs: { ...get().docs, [path]: { ...doc, ...change } } })
  }
  return {
    projectId: null,
    docs: {},
    reveal: null,
    async load(projectId, path) {
      if (get().docs[path] && get().docs[path]!.kind !== 'error') return
      set({ projectId, docs: { ...get().docs, [path]: { path, kind: 'loading', ...blank } } })
      try {
        const f = await api('files:read', projectId, path)
        patch(path, { kind: f.kind, saved: f.content, value: f.content, mtimeMs: f.mtimeMs, ...(f.dataUrl ? { dataUrl: f.dataUrl } : {}) })
      } catch (error) {
        patch(path, { kind: 'error', error: errorText(error) })
      }
    },
    edit: (path, value) => patch(path, { value }),
    async save(path, force = false) {
      const { projectId, docs } = get()
      const doc = docs[path]
      if (!projectId || !doc || doc.kind !== 'text') return true
      const value = doc.value
      const result = await api('files:save', projectId, path, value, force ? null : doc.mtimeMs)
      if (!result.ok) {
        patch(path, { conflict: true })
        return false
      }
      patch(path, { saved: value, mtimeMs: result.mtimeMs, conflict: false })
      return true
    },
    close(path) {
      const { [path]: _closed, ...docs } = get().docs
      set({ docs })
    },
    reset: () => set({ docs: {}, projectId: null, reveal: null }),
    dirtyPaths: () => Object.values(get().docs).filter((d) => d.value !== d.saved).map((d) => d.path),
    revealLine: (path, line) => set({ reveal: { path, line } }),
    externalChange(paths) {
      const { projectId, docs } = get()
      for (const path of paths) {
        const doc = docs[path]
        if (!doc || !projectId || doc.kind === 'loading') continue
        void api('files:read', projectId, path).then((f) => {
          const now = get().docs[path]
          if (!now || f.mtimeMs === now.mtimeMs) return
          if (f.content === now.saved && f.kind === 'text') patch(path, { mtimeMs: f.mtimeMs })
          else if (now.value !== now.saved) patch(path, { conflict: true })
          else patch(path, { kind: f.kind, saved: f.content, value: f.content, mtimeMs: f.mtimeMs, ...(f.dataUrl ? { dataUrl: f.dataUrl } : {}) })
        }).catch(() => {
          // Deleted on disk. Keep what is open so nothing is lost; saving recreates it.
          const now = get().docs[path]
          if (now?.kind === 'text') patch(path, { mtimeMs: null, saved: '\0' })
        })
      }
    }
  }
})
export const isDirty = (doc: Doc | undefined): boolean => doc !== undefined && doc.value !== doc.saved
