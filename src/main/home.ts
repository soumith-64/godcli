import { app } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

export const NAME = 'Linkit AI'
/** What the app was called until 0.7.0. */
const EARLIER = 'NeuroDesk AI'

// Tests and side-by-side development copies use their own data folder.
const own = app.isPackaged ? undefined : process.env.LINKIT_DATA_DIR
if (own) app.setPath('userData', own)

/**
 * True when this computer has the data of the app under its earlier name and none under the new one. That data stays
 * where it is: the keychain entry that protects the saved keys, and the window's own storage, are tied to the old names.
 */
export const isEarlier = !own && !app.commandLine.hasSwitch('user-data-dir') && !existsSync(join(app.getPath('appData'), NAME, 'linkit.db')) && existsSync(join(app.getPath('appData'), EARLIER, 'neurodesk.db'))
if (isEarlier) {
  app.setPath('userData', join(app.getPath('appData'), EARLIER))
  // Electron names the keychain entry after the app as it starts. `index.ts` sets the new name once it has.
  app.setName(EARLIER)
}

export const HOST = isEarlier ? 'neurodesk' : 'linkit'
export const DATABASE = isEarlier ? 'neurodesk.db' : 'linkit.db'
