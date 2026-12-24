import type { Bridge } from '@shared/ipc'
import { plainText } from '@shared/problems'

declare global {
  interface Window {
    neurodesk: Bridge
  }
}
export const api = window.neurodesk.invoke
export const on = window.neurodesk.on

/** Electron prefixes errors from the main process, which writes the full text to its log. People see a plain sentence. */
export const errorText = (error: unknown): string =>
  plainText((error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
