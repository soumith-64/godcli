/** Addresses on this computer, which are the only servers the preview shows. */
const LOCAL = /http:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):\d{2,5}(?:\/[^\s"'<>)\]]*)?/
// Colour codes can sit in the middle of an address that a program prints.
// eslint-disable-next-line no-control-regex
const COLOURS = /\x1b\[[0-9;]*[A-Za-z]/g

/** The first address of a local server in some program output, in a form the preview can open. */
export function localUrl(output: string): string | null {
  // An address at the very end may still be half printed.
  const found = LOCAL.exec(output.replace(COLOURS, '').replace(/\S+$/, ''))?.[0]
  return found ? found.replace(/\/\/(?:0\.0\.0\.0|\[::1?\])/, '//localhost').replace(/[.,;:]+$/, '') : null
}
export const isLocalUrl = (url: string): boolean => /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?(\/|$)/.test(url)

/** The address of a project file in the preview. */
export const fileUrl = (projectId: string, path: string): string => `preview://${projectId}/${path.split('/').map(encodeURIComponent).join('/')}`

/** What the person typed: a file of the project, or a server on this computer. Null for anything else. */
export function toPreviewUrl(projectId: string, typed: string): string | null {
  const text = typed.trim()
  if (!text) return null
  if (text.startsWith(`preview://${projectId}/`)) return text
  if (/^\d{2,5}$/.test(text)) return `http://localhost:${text}/`
  if (/^(localhost|127\.0\.0\.1)(:|\/|$)/.test(text)) return `http://${text}`
  if (/^[a-z][a-z0-9+.-]*:/i.test(text)) return isLocalUrl(text) ? text : null
  return fileUrl(projectId, text.replace(/^\.?\/+/, ''))
}
