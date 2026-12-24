import { desktopCapturer, screen, shell, systemPreferences } from 'electron'
import type { ScreenSource } from '@shared/types'

/** Lists the screens and windows that can be pictured, with a small preview of each. */
export async function screenSources(): Promise<ScreenSource[]> {
  if (process.platform === 'darwin' && systemPreferences.getMediaAccessStatus('screen') !== 'granted') {
    // Asking once makes macOS list the app under Screen Recording, where the person can switch it on.
    await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }).catch(() => [])
    void shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture')
    throw new Error('macOS has not allowed screenshots yet. Turn on NeuroDesk AI under Screen Recording, then open NeuroDesk again.')
  }
  const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 200 } })
  return sources.filter((s) => !s.thumbnail.isEmpty()).map((s) => ({ id: s.id, name: s.name, kind: s.id.startsWith('screen') ? 'screen' : 'window', preview: s.thumbnail.toDataURL() }))
}

/** One full-size picture of the chosen screen or window, as base64 PNG. */
export async function captureSource(id: string): Promise<string> {
  const { size, scaleFactor } = screen.getPrimaryDisplay()
  const sources = await desktopCapturer.getSources({ types: [id.startsWith('screen') ? 'screen' : 'window'], thumbnailSize: { width: Math.round(size.width * scaleFactor), height: Math.round(size.height * scaleFactor) } })
  const source = sources.find((s) => s.id === id)
  if (!source || source.thumbnail.isEmpty()) throw new Error('That window is no longer open')
  return source.thumbnail.toPNG().toString('base64')
}
