// node-pty's published macOS helper is not marked executable, and the terminal cannot start without it.
import { chmodSync, existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

export function fixPty(modules) {
  const dir = join(modules, 'node-pty/prebuilds')
  if (!existsSync(dir)) return
  for (const name of readdirSync(dir)) {
    const helper = join(dir, name, 'spawn-helper')
    if (existsSync(helper)) chmodSync(helper, 0o755)
  }
}
/** electron-builder calls this after copying the app. */
export default function afterPack({ appOutDir, packager, electronPlatformName }) {
  const resources = electronPlatformName === 'darwin' ? join(appOutDir, `${packager.appInfo.productFilename}.app/Contents/Resources`) : join(appOutDir, 'resources')
  fixPty(join(resources, 'app.asar.unpacked/node_modules'))
}
if (process.argv[1]?.endsWith('fix-pty.mjs')) fixPty('node_modules')
