import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { resolveInside } from './files'
import { isSensitivePath } from './redact'

/**
 * The project file that a preview address stands for. Hidden files and credentials are never served, because a page
 * in the preview runs its own scripts and may reach the internet.
 */
export function previewFile(root: string, url: string): string {
  const path = decodeURIComponent(new URL(url).pathname).replace(/^\/+/, '')
  if (path.split(/[\\/]/).some((part) => part.startsWith('.')) || isSensitivePath(path)) throw new Error('Not shown in the preview')
  const file = resolveInside(root, path || '.')
  return existsSync(file) && statSync(file).isDirectory() ? resolveInside(root, join(path || '.', 'index.html')) : file
}
export const previewSource = (root: string, url: string): string => pathToFileURL(previewFile(root, url)).toString()
