import { app, BrowserWindow, dialog, Menu, nativeTheme, net, protocol, safeStorage, session, shell, systemPreferences } from 'electron'
import { mkdirSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isLocalUrl } from '@shared/preview'
import type { PushEvent, PushEvents } from '@shared/types'
import { AgentManager } from './agents/manager'
import { Orchestra } from './agents/orchestra'
import { openDatabase } from './db/database'
import { Store } from './db/store'
import { DATABASE, HOST, NAME } from './home'
import { registerIpc } from './ipc'
import { buildMenu } from './menu'
import { Checkpoints } from './services/checkpoints'
import { Credentials } from './services/credentials'
import { loadShellEnv } from './services/exec'
import { askForFolder, ProjectWatcher } from './services/files'
import { log } from './services/logger'
import { MediaWorker, Speech } from './services/media'
import { isInside } from './services/policy'
import { previewSource } from './services/preview'
import { ProjectMemory } from './services/project-memory'
import { Terminals } from './services/terminals'
import { Workspaces } from './services/workspaces'
import createMediaWorker from './media/worker?nodeWorker'

const here = dirname(fileURLToPath(import.meta.url))
const rendererDir = join(here, '../renderer')
const devUrl = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL
const isTrustedUrl = (url: string): boolean => url.startsWith(`app://${HOST}/`) || (devUrl !== undefined && url.startsWith(`${devUrl}/`))

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } }, { scheme: 'preview', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }])

const CSP = [
  "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:",
  "worker-src 'self' blob:", 'frame-src preview: http://localhost:* http://127.0.0.1:*', "connect-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"
].join('; ')

let window: BrowserWindow | null = null
let activityWindow: BrowserWindow | null = null
const push = <E extends PushEvent>(event: E, payload: PushEvents[E]): void => {
  for (const w of [window, activityWindow]) if (w && !w.isDestroyed()) w.webContents.send(event, payload)
}
/** What every window of the app must hold to, whichever page it shows. */
const PREFERENCES = { preload: join(here, '../preload/index.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, spellcheck: true } as const
function guard(w: BrowserWindow, zoom: () => number): void {
  w.once('ready-to-show', () => w.show())
  w.webContents.on('did-finish-load', () => w.webContents.setZoomFactor(zoom()))
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  w.webContents.on('context-menu', (_event, { isEditable, selectionText, editFlags }) => {
    if (!isEditable && !selectionText.trim()) return
    Menu.buildFromTemplate([
      ...(isEditable ? [{ role: 'cut', enabled: editFlags.canCut } as const] : []), { role: 'copy', enabled: editFlags.canCopy },
      ...(isEditable ? [{ role: 'paste', enabled: editFlags.canPaste } as const] : []), { type: 'separator' }, { role: 'selectAll' }
    ]).popup({ window: w })
  })
  w.webContents.on('will-navigate', (event, url) => { if (!isTrustedUrl(url)) event.preventDefault() })
  w.webContents.on('will-attach-webview', (event) => event.preventDefault())
  w.webContents.on('render-process-gone', (_e, details) => {
    log.error('window', `The window stopped (${details.reason})`)
    if (details.reason !== 'clean-exit' && !w.isDestroyed()) w.reload()
  })
}
const pageUrl = (query = ''): string => `${devUrl ? `${devUrl}/index.html` : `app://${HOST}/index.html`}${query}`

/** The window that shows only what an agent is doing. */
const activity = (zoom: () => number) => ({
  open(conversationId: string): void {
    if (activityWindow) {
      if (activityWindow.isMinimized()) activityWindow.restore()
      activityWindow.focus()
      push('activity:target', { conversationId })
      return
    }
    const w = new BrowserWindow({ width: 760, height: 780, minWidth: 420, minHeight: 360, show: false, backgroundColor: '#0c0c11', title: 'Agent activity', autoHideMenuBar: true, webPreferences: PREFERENCES })
    activityWindow = w
    guard(w, zoom)
    w.on('page-title-updated', (event) => event.preventDefault())
    w.on('closed', () => (activityWindow = null))
    void w.loadURL(pageUrl(`?activity=${encodeURIComponent(conversationId)}`))
  },
  follow(conversationId: string): void {
    if (activityWindow) push('activity:target', { conversationId })
  },
  pin(onTop: boolean): void {
    activityWindow?.setAlwaysOnTop(onTop)
  },
  file(path: string): void {
    push('files:show', { path })
    window?.focus()
  }
})

function createWindow(zoom: () => number): void {
  const isMac = process.platform === 'darwin'
  window = new BrowserWindow({
    width: 1440, height: 900, minWidth: 880, minHeight: 560, show: false, backgroundColor: '#0c0c11', title: 'Linkit AI',
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    ...(isMac ? { trafficLightPosition: { x: 16, y: 15 } } : { titleBarOverlay: { color: '#00000000', symbolColor: '#a1a1aa', height: 44 } }),
    webPreferences: PREFERENCES
  })
  guard(window, zoom)
  window.on('closed', () => {
    window = null
    activityWindow?.close()
  })
  // Errors on a page in the preview, so the person can hand them to an agent.
  window.webContents.on('console-message', ({ level, message, lineNumber, sourceId, frame }) => {
    if (level === 'error' && frame && frame !== window?.webContents.mainFrame && (frame.url.startsWith('preview:') || isLocalUrl(frame.url))) push('preview:problem', { message: message.slice(0, 2000), source: sourceId.slice(0, 500), line: lineNumber })
  })
  void window.loadURL(pageUrl())
}

async function main(): Promise<void> {
  app.setName(NAME)
  const dataDir = app.getPath('userData')
  mkdirSync(dataDir, { recursive: true })
  log.writeTo(join(dataDir, 'logs'))
  log.onEntry = (entry) => push('log', entry)

  protocol.handle('app', async (request) => {
    const url = new URL(request.url)
    const file = normalize(join(rendererDir, decodeURIComponent(url.pathname)))
    if (url.host !== HOST || !isInside(rendererDir, file)) return new Response('Not found', { status: 404 })
    const response = await net.fetch(pathToFileURL(file).toString())
    const headers = new Headers(response.headers)
    headers.set('Content-Security-Policy', CSP)
    return new Response(response.body, { status: response.status, headers })
  })
  // The microphone, and only the sound, may be used in the seconds after the person presses the button.
  // The app's own pages may also put text on the clipboard, for its Copy buttons. Nothing else is allowed, and nothing may read it.
  let microphoneUntil = 0
  const armMicrophone = async (): Promise<boolean> => {
    if (process.platform === 'darwin' && !(await systemPreferences.askForMediaAccess('microphone'))) return false
    microphoneUntil = Date.now() + 5000
    return true
  }
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) => {
    const types = 'mediaTypes' in details ? (details.mediaTypes ?? []) : []
    callback((permission === 'clipboard-sanitized-write' && isTrustedUrl(details.requestingUrl)) || permission === 'media' && types.length === 1 && types[0] === 'audio' && Date.now() < microphoneUntil && isTrustedUrl(details.requestingUrl))
  })
  session.defaultSession.setPermissionCheckHandler((_contents, permission, origin, details) => (permission === 'clipboard-sanitized-write' && isTrustedUrl(`${origin.replace(/\/$/, '')}/`)) || permission === 'media' && details.mediaType === 'audio' && Date.now() < microphoneUntil)

  const { db, recoveredFrom } = openDatabase(join(dataDir, DATABASE))
  const store = new Store(db)
  const memory = new ProjectMemory(store, join(dataDir, 'private-memory'))
  store.closeInterrupted()
  const settings = store.settings()
  if (settings.retentionDays > 0) {
    store.purgeOlderThan(settings.retentionDays)
    void memory.purgeHistory(settings.retentionDays, (path) => askForFolder(path, () => {}))
  }
  nativeTheme.themeSource = settings.colorMode

  protocol.handle('preview', async (request) => {
    try {
      const project = store.projects().find((p) => p.id === new URL(request.url).host)
      if (!project) throw new Error('No such project')
      const response = await net.fetch(previewSource(project.path, request.url))
      const headers = new Headers(response.headers)
      headers.set('Cache-Control', 'no-store')
      return new Response(response.body, { status: response.status, headers })
    } catch {
      return new Response('This file is not in the project, or is not shown in the preview.', { status: 404, headers: { 'Content-Type': 'text/plain' } })
    }
  })
  // Some local servers forbid being shown inside another page, which is all the preview does.
  session.defaultSession.webRequest.onHeadersReceived({ urls: ['http://localhost/*', 'http://127.0.0.1/*'], types: ['subFrame'] }, ({ responseHeaders = {} }, done) => {
    done({ responseHeaders: Object.fromEntries(Object.entries(responseHeaders).filter(([name]) => name.toLowerCase() !== 'x-frame-options').map(([name, values]) => [name, name.toLowerCase() === 'content-security-policy' ? values.map((v) => v.replace(/frame-ancestors[^;]*;?/i, '')) : values])) })
  })

  // A long shell profile can take seconds, so the window does not wait for it. Finding the agents does.
  const shellReady = loadShellEnv()
  const checkpoints = new Checkpoints(join(dataDir, 'checkpoints'))
  const credentials = new Credentials(join(dataDir, 'credentials.json'), safeStorage, () => {
    log.info('keys', 'Waiting for the system to unlock the saved keys')
    push('notice', { level: 'warn', text: process.platform === 'darwin' ? 'macOS may be asking for your Mac password, so that Linkit AI can read the API keys you saved. Choose Always Allow. Everything else keeps working.' : 'Reading your saved API keys is taking a while.' })
  })
  const terminals = new Terminals((id, data) => push('terminal:data', { id, data }), (id, exitCode) => push('terminal:exit', { id, exitCode }))
  const watcher = new ProjectWatcher((projectId, paths) => push('files:changed', { projectId, paths }))
  const workspaces = new Workspaces(join(dataDir, 'workspaces'))
  void workspaces.sweep(store.conversationIds())
  const media = new MediaWorker(() => createMediaWorker({}))
  const speech = new Speech(join(dataDir, 'speech'), media, net.fetch as typeof fetch, (status) => push('speech:status', status))
  const agents = new AgentManager(store, memory, checkpoints, credentials, workspaces, join(dataDir, 'attachments'), app.getVersion(), push)

  const zoom = (): number => store.settings().uiScale
  registerIpc({ store, memory, agents, orchestra: new Orchestra(store, agents, push), activity: activity(zoom), checkpoints, credentials, terminals, media, speech, armMicrophone, watcher, push, window: () => window, dataDir, isTrustedUrl })
  Menu.setApplicationMenu(buildMenu((command) => push('menu', { command })))
  createWindow(zoom)
  // Reading a saved key can make macOS ask for a password, and everything here waits until it is answered. So the
  // window is on screen first, and the person can see which app is asking. The window's own `show` event is no use for
  // this: macOS holds it back for as long as other windows cover this one, and nothing would connect until then.
  let begun = false
  const begin = (): void => {
    if (begun) return
    begun = true
    log.info('window', `Ready ${Math.round(performance.now())} ms after the start`)
    setTimeout(() => void shellReady.then(() => agents.refresh()).then(() => agents.connectAll()), 300)
  }
  window!.once('ready-to-show', begin)
  setTimeout(begin, 5000)
  if (recoveredFrom) {
    window!.webContents.once('did-finish-load', () => push('notice', { level: 'error', text: `Your history could not be read, so a new one was started. The old file was kept at ${recoveredFrom}` }))
  }

  app.on('activate', () => { if (!window) createWindow(zoom) })
  app.on('before-quit', () => {
    watcher.stop()
    agents.closeAll()
    terminals.killAll()
    media.close()
  })
  app.on('will-quit', () => {
    store.closeInterrupted()
    memory.close()
    db.close()
  })
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
  app.whenReady().then(main).catch((error: Error) => {
    dialog.showErrorBox('Linkit AI could not start', error.message)
    app.exit(1)
  })
}
