// Electron no longer downloads its program during `npm install`. Its own command fetches it on first use, but
// electron-vite starts the program directly and fails with "Electron uninstall" when it is missing.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const folder = dirname(createRequire(import.meta.url).resolve('electron/package.json'))
const named = join(folder, 'path.txt')
if (!process.env.ELECTRON_EXEC_PATH && !(existsSync(named) && existsSync(join(folder, 'dist', readFileSync(named, 'utf8'))))) {
  console.log('Downloading Electron, which runs the window. This happens once and is a little over 100 MB.')
  const { status } = spawnSync(process.execPath, [join(folder, 'install.js')], { stdio: 'inherit' })
  if (status !== 0) {
    console.error('\nElectron could not be downloaded. Check the internet connection, then run the same command again. On a network with a proxy, set HTTPS_PROXY first.')
    process.exit(1)
  }
}
