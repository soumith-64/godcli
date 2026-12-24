import type { FileChange } from '@shared/types'
import { useConfirm } from '@/components/ui'
import { api, errorText } from '@/lib/api'
import { useApp } from '@/state/app'

/** Undoes one recorded change, asking first and asking again if the file has moved on since. */
export function useRevert(): (change: FileChange) => Promise<void> {
  const confirm = useConfirm()
  return async (change) => {
    const { notify } = useApp.getState()
    const result = { added: 'The file will be deleted, because it did not exist before.', deleted: 'The file will be put back.', modified: 'The file goes back to how it was before the agent changed it.' }[change.kind]
    if (!(await confirm({ title: `Undo changes to ${change.path}?`, body: result, action: 'Undo change' }))) return
    try {
      let outcome = await api('changes:revert', change.id, false)
      if (!outcome.ok && outcome.reason === 'modified-since') {
        if (!(await confirm({ title: 'This file has changed since', body: 'Undoing now also discards every edit made to it after the agent finished.', action: 'Discard and undo', danger: true }))) return
        outcome = await api('changes:revert', change.id, true)
      }
      if (outcome.ok) notify('success', `Undid the changes to ${change.path}`)
      else notify('error', 'The checkpoint for this change is no longer available.')
    } catch (error) {
      notify('error', errorText(error))
    }
  }
}
