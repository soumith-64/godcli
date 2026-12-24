// Electron no longer downloads its program during `npm install`. Its own command fetches it on first use, but
// electron-vite starts the program directly and fails with "Electron uninstall" when it is missing.
// This runs after an install and again before a start, where it does nothing if the program is there.
import './check-node.mjs'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const installing = process.env.npm_lifecycle_event === 'postinstall'

function folderOfElectron() {
  try {
    return dirname(createRequire(import.meta.url).resolve('electron/package.json'))
  } catch {
    return null
  }
}

const folder = folderOfElectron()
if (!folder) {
  // An install without the development packages has no Electron, and does not need it.
  if (installing) process.exit(0)
  console.error('\nThe project is not installed yet. Run:  npm install\n')
  process.exit(1)
}
const named = join(folder, 'path.txt')
const ready = process.env.ELECTRON_EXEC_PATH || (existsSync(named) && existsSync(join(folder, 'dist', readFileSync(named, 'utf8'))))
if (!ready && !(installing && process.env.ELECTRON_SKIP_BINARY_DOWNLOAD)) {
  console.log('Downloading Electron, which runs the window. This happens once and is a little over 100 MB.')
  const { status } = spawnSync(process.execPath, [join(folder, 'install.js')], { stdio: 'inherit' })
  if (status !== 0) {
    console.error('\nElectron was not downloaded. The error above says why. If it is about the connection, check the internet; on a network with a proxy, set HTTPS_PROXY.')
    console.error(installing ? 'Everything else is installed. `npm start` will try the download again.' : 'Then run the same command again.')
    // The rest of the install is good, so a failed download does not undo it.
    process.exit(installing ? 0 : 1)
  }
}
