import { create } from 'zustand'
import type { OrchestraRun } from '@shared/types'
import { api, errorText, on } from '@/lib/api'
import { useApp } from './app'

interface OrchestraState {
  /** Newest first, for the project that is open. */
  runs: OrchestraRun[]
  projectId: string | null
  /** The run on the page. Kept here so that it is still there after a look at another tab. */
  shown: string | null
  load(projectId: string): Promise<void>
}
export const useOrchestra = create<OrchestraState>()((set) => ({
  runs: [],
  projectId: null,
  shown: null,
  async load(projectId) {
    try {
      set({ projectId, runs: await api('orchestra:runs', projectId) })
    } catch (error) {
      useApp.getState().notify('error', errorText(error))
    }
  }
}))
export function subscribeToOrchestra(): void {
  on('orchestra:run', (run) => {
    const { runs, projectId } = useOrchestra.getState()
    if (projectId !== null && run.projectId !== projectId) return
    useOrchestra.setState({ ...(run.status === 'running' ? { shown: run.id } : {}), runs: runs.some((r) => r.id === run.id) ? runs.map((r) => (r.id === run.id ? run : r)) : [run, ...runs] })
  })
}
