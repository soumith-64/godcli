import type { Bridge } from '@shared/ipc'

declare global {
  interface Window {
    neurodesk: Bridge
  }
}
export const api = window.neurodesk.invoke
export const on = window.neurodesk.on

/** Electron prefixes errors from the main process; people should only see the message. */
export const errorText = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
