import { app, dialog, ipcMain, shell, type BrowserWindow } from 'electron'
import { existsSync, statSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, isAbsolute, join, parse } from 'node:path'
import { z } from 'zod'
import type { Channel, IpcApi } from '@shared/ipc'
import { MEMORY_CATEGORIES, TASK_STATUSES, type Project, type Settings } from '@shared/types'
import type { Orchestra } from './agents/orchestra'
import type { AgentManager, Push } from './agents/manager'
import type { Store } from './db/store'
import { folderSize, type Checkpoints } from './services/checkpoints'
import type { Credentials } from './services/credentials'
import { loadShellEnv } from './services/exec'
import * as files from './services/files'
import * as git from './services/git'
import { importInstructions, similarMemories } from './services/instructions'
import { newMemory, type ProjectMemory } from './services/project-memory'
import { textInImage, type MediaWorker, type Speech } from './services/media'
import { captureSource, screenSources } from './services/screen'
import { log } from './services/logger'
import { isLocalUrl } from '@shared/preview'
import { previewFile } from './services/preview'
import { redact } from './services/redact'
import type { Terminals } from './services/terminals'

export interface Services {
  store: Store
  memory: ProjectMemory
  agents: AgentManager
  orchestra: Orchestra
  /** The separate window that shows what an agent is doing. */
  activity: { open(conversationId: string): void; follow(conversationId: string): void; pin(onTop: boolean): void; file(path: string): void }
  checkpoints: Checkpoints
  credentials: Credentials
  terminals: Terminals
  media: MediaWorker
  speech: Speech
  /** Lets the window use the microphone for the next few seconds. False when the system refuses. */
  armMicrophone: () => Promise<boolean>
  watcher: files.ProjectWatcher
  push: Push
  window: () => BrowserWindow | null
  dataDir: string
  isTrustedUrl: (url: string) => boolean
}

const id = z.string().min(1).max(200)
const path = z.string().max(4096)
const text = z.string().max(5_000_000)
const profile = z.enum(['read-only', 'manual', 'automatic', 'full'])
const themeId = z.enum(['claude', 'codex', 'gemini', 'copilot', 'muse', 'ollama', 'neurodesk'])
const hex = z.string().regex(/^#[0-9a-f]{6}$/i)
const memoryInput = z.object({ category: z.enum(MEMORY_CATEGORIES), title: z.string().trim().min(1).max(300), content: z.string().trim().min(1).max(20_000) })
const priority = z.enum(['low', 'normal', 'high'])
const taskInput = z.object({ title: z.string().trim().min(1).max(300), description: z.string().max(20_000), priority })
const customAgent = z.object({
  id: z.string().regex(/^custom:[\w-]{1,60}$/), name: z.string().trim().min(1).max(60), command: z.string().trim().min(1).max(1000), args: z.array(z.string().max(1000)).max(50),
  palette: z.object({ primary: hex, accent: hex, secondary: hex, background: hex }).nullable()
})
/** Keys may only travel in the clear to this computer or the person's own network. */
const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|[\w-]+\.local)$/i
const reachable = (v: string): boolean => {
  const url = URL.parse(v)
  return url !== null && !url.username && (url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL_HOST.test(url.hostname)))
}
const customProvider = z.object({
  id: z.string().regex(/^key:[\w-]{1,60}$/), name: z.string().trim().min(1).max(60),
  baseUrl: z.string().trim().max(500).transform((v) => v.replace(/\/+$/, '').replace(/\/chat\/completions$/, '')).refine((v) => reachable(v), 'must be an https address, or an http address on your own network')
})
const role = z.object({ id: z.string().regex(/^[\w-]{1,60}$/), name: z.string().trim().min(1).max(60), instructions: z.string().trim().min(1).max(8000), readOnly: z.boolean() })
const slug = z.string().regex(/^[\w-]{1,60}$/)
const ruleSet = z.object({ id: slug, name: z.string().trim().min(1).max(60), text: z.string().trim().min(1).max(20_000) })
const member = z.object({
  id: slug, name: z.string().trim().min(1).max(40).regex(/^[^:\]\n]+$/, 'may not contain a colon'), part: z.enum(['lead', 'worker', 'reviewer']), agentId: id.nullable(), model: z.string().max(200).nullable(),
  instructions: z.string().trim().min(1).max(8000), rules: z.array(slug).max(20)
})
const team = z.object({ id: slug, name: z.string().trim().min(1).max(60), description: z.string().trim().max(200), rules: z.array(slug).max(20), members: z.array(member).min(1).max(8) })
const mcpServer = z.object({
  id: z.string().regex(/^[\w-]{1,60}$/), name: z.string().regex(/^[\w-]{1,30}$/, 'may only use letters, numbers, - and _'), command: z.string().trim().max(1000), args: z.array(z.string().max(2000)).max(50),
  url: z.string().trim().max(1000).refine((v) => v === '' || reachable(v), 'must be an https address, or an http address on your own network'),
  secrets: z.array(z.string().regex(/^[\w-]{1,100}$/)).max(20), enabled: z.boolean()
}).refine((s) => (s.command === '') !== (s.url === ''), 'needs either a command or an address')
const rule = z.string().trim().min(1).max(300)
const permissionRules = z.object({
  allow: z.array(rule).max(200), block: z.array(rule).max(200),
  folders: z.array(path.refine((p) => isAbsolute(p) && parse(p).root !== p, 'must be a folder, not a whole disk')).max(50)
})
const settings = z.object({
  onboarded: z.boolean(), colorMode: z.enum(['dark', 'light']), theme: z.union([z.literal('auto'), themeId]), environmentEffects: z.boolean(), chatEffect: z.enum(['snow', 'particles', 'off']), followAgent: z.boolean(),
  season: z.enum(['auto', 'none', 'winter', 'spring', 'summer', 'autumn', 'monsoon']), region: z.string().max(10), timeLighting: z.boolean(),
  animationIntensity: z.number().min(0).max(1), reducedMotion: z.enum(['system', 'on', 'off']), batterySaver: z.boolean(), transparency: z.boolean(),
  highContrast: z.boolean(), uiScale: z.number().min(0.8).max(1.5), editorFontSize: z.number().min(9).max(28), editorMinimap: z.boolean(),
  editorWordWrap: z.boolean(), editorAutosave: z.boolean(), terminalFontSize: z.number().min(9).max(28), terminalShell: path, defaultAgent: id,
  defaultPermission: profile, automaticMemory: z.boolean(), memoryBudget: z.number().int().min(500).max(40_000), memoryBlockedAgents: z.array(id).max(100),
  checkpoints: z.boolean(), retentionDays: z.number().int().min(0).max(3650), customAgents: z.array(customAgent).max(50), customProviders: z.array(customProvider).max(50),
  executableOverrides: z.record(id, path), limitFallback: id.nullable(), switchWhenSlow: z.boolean(), slowAfter: z.number().int().min(20).max(900), teams: z.array(team).max(50), ruleSets: z.array(ruleSet).max(100), switchWhenBusy: z.boolean(), disconnected: z.array(id).max(50), freeLimit: z.object({ on: z.boolean(), flash: z.number().int().min(1).max(100_000), lite: z.number().int().min(1).max(100_000) }), roles: z.array(role).max(50),
  mcpServers: z.array(mcpServer).max(50).refine((all) => new Set(all.map((s) => s.name)).size === all.length, 'must have different names'),
  permissionRules, bookmarks: z.array(z.object({ projectId: id, path: path.min(1) })).max(500), embeddingModel: z.string().trim().max(200),
  layout: z.object({
    railOpen: z.boolean(), sidebar: z.boolean(), sidebarWidth: z.number().min(180).max(560), intel: z.boolean(), intelWidth: z.number().min(220).max(560), bottom: z.boolean(), bottomHeight: z.number().min(120).max(900)
  })
}).partial().strict()
const attachment = z.object({ name: z.string().min(1).max(255), mime: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'text/plain']), data: z.string().max(28_000_000) })
const kind = z.enum(['prompt', 'read', 'edit', 'search', 'command', 'web', 'tool', 'approval', 'error', 'switch', 'memory', 'checkpoint', 'git', 'turn'])

const optional = <T extends z.ZodTypeAny>(shape: T) => shape.optional()

export function registerIpc(s: Services): void {
  const { store, agents, terminals, push } = s

  /** Rejects calls from any page that is not the app itself, then validates every argument. */
  function handle<C extends Channel>(channel: C, args: z.ZodTypeAny, fn: (...args: Parameters<IpcApi[C]>) => ReturnType<IpcApi[C]> | Promise<ReturnType<IpcApi[C]>>): void {
    ipcMain.handle(channel, async (event, ...raw: unknown[]) => {
      if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame || !s.isTrustedUrl(event.senderFrame.url)) throw new Error('Blocked')
      const parsed = args.safeParse(raw)
      if (!parsed.success) throw new Error(`Invalid request: ${parsed.error.issues[0]?.path.join('.')} ${parsed.error.issues[0]?.message}`)
      try {
        return await fn(...(parsed.data as Parameters<IpcApi[C]>))
      } catch (error) {
        log.error(channel, error)
        throw new Error(redact(error instanceof Error ? error.message : String(error)), { cause: error })
      }
    })
  }
  const none = z.tuple([])
  const localModel = z.string().regex(/^[\w.-]+(\/[\w.-]+)*(:[\w.-]+)?$/).max(200)
const one = z.tuple([id])

  const withExists = (p: Omit<Project, 'exists'>): Project => ({ ...p, exists: existsSync(p.path) })
  const project = (projectId: string): Project => {
    const found = store.projects().find((p) => p.id === projectId)
    if (!found) throw new Error('Project not found')
    return withExists(found)
  }
  const root = (projectId: string): string => {
    const p = project(projectId)
    if (!p.exists) throw new Error('The project folder is missing. It may have been moved or deleted.')
    return p.path
  }
  const addProject = (dir: string): Project => project(store.upsertProject(basename(dir) || dir, dir))

  // App and settings
  handle('app:info', none, () => ({
    version: app.getVersion(), platform: process.platform, electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node,
    locale: app.getLocale(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
  }))
  handle('app:openExternal', z.tuple([z.string().max(4000)]), async (url) => {
    if (!/^https:\/\//i.test(url)) throw new Error('Only https links can be opened')
    await shell.openExternal(url)
  })
  handle('settings:get', none, () => store.settings())
  handle('settings:set', z.tuple([settings]), (patch) => {
    const next = store.setSettings(patch as Partial<Settings>)
    if (patch.uiScale) s.window()?.webContents.setZoomFactor(next.uiScale)
    if (patch.customProviders || patch.mcpServers) agents.forgetRemovedKeys()
    if (patch.customAgents || patch.customProviders || patch.executableOverrides) void agents.refresh()
    return next
  })
  handle('settings:reset', none, () => store.resetSettings())

  // Projects
  handle('projects:list', none, () => store.projects().map(withExists))
  handle('projects:pick', none, async () => {
    const result = await dialog.showOpenDialog(s.window()!, { title: 'Open a project folder', properties: ['openDirectory', 'createDirectory'] })
    return result.filePaths[0] ? addProject(result.filePaths[0]) : null
  })
  handle('projects:create', z.tuple([z.string().trim().min(1).max(120).regex(/^[^\\/:*?"<>|]+$/, 'has characters that folder names cannot use')]), async (name) => {
    if (/^\.+$/.test(name)) throw new Error('Choose another name')
    const result = await dialog.showOpenDialog(s.window()!, { title: `Choose where to create ${name}`, buttonLabel: 'Create here', properties: ['openDirectory', 'createDirectory'] })
    if (!result.filePaths[0]) return null
    const dir = join(result.filePaths[0], name)
    if (existsSync(dir)) throw new Error(`${name} already exists there. Open it instead.`)
    await mkdir(dir)
    return addProject(dir)
  })
  handle('projects:open', one, async (projectId) => {
    const dir = root(projectId)
    await files.askForFolder(dir, () => {
      log.info('files', 'Waiting for the system to open the project folder')
      push('notice', { level: 'warn', text: process.platform === 'darwin' ? `macOS is asking whether Linkit AI may open “${basename(dir)}”. Look for its window and answer it, and the project opens.` : `“${basename(dir)}” is taking a while to open.` })
    })
    store.touchProject(projectId)
    try {
      s.watcher.start(projectId, dir)
    } catch (error) {
      log.error('watcher', error)
      push('notice', { level: 'warn', text: 'Changes made outside Linkit will not show up until you refresh.' })
    }
    agents.adoptProject(projectId)
    return project(projectId)
  })
  handle('projects:remove', one, async (projectId) => {
    for (const c of store.conversations(projectId)) await agents.forget(c.id)
    s.memory.forgetProject(projectId)
    store.removeProject(projectId)
    await s.checkpoints.clear(projectId)
  })

  // Files
  const file = z.tuple([id, path.min(1)])
  handle('files:list', z.tuple([id, path]), (p, dir) => files.listDir(root(p), dir))
  handle('files:read', file, (p, f) => files.readProjectFile(root(p), f))
  handle('files:save', z.tuple([id, path.min(1), text, z.number().nullable()]), (p, f, content, mtime) => files.saveProjectFile(root(p), f, content, mtime))
  handle('files:create', z.tuple([id, path.min(1), z.boolean()]), (p, f, isDir) => files.createEntry(root(p), f, isDir))
  handle('files:rename', z.tuple([id, path.min(1), path.min(1)]), (p, from, to) => files.renameEntry(root(p), from, to))
  handle('files:duplicate', file, (p, f) => files.duplicateEntry(root(p), f))
  handle('files:trash', file, async (p, f) => {
    const target = files.resolveInside(root(p), f)
    if (target === root(p)) throw new Error('The project folder itself cannot be deleted here')
    await shell.trashItem(target)
  })
  handle('files:reveal', z.tuple([id, path]), (p, f) => shell.showItemInFolder(files.resolveInside(root(p), f)))
  handle('files:index', one, (p) => files.indexFiles(root(p)))
  handle('files:search', z.tuple([id, z.string().min(2).max(200)]), (p, q) => files.searchFiles(root(p), q))

  // Conversations
  handle('conversations:list', one, (p) => store.conversations(p))
  handle('conversations:get', one, (c) => store.conversation(c))
  handle('conversations:create', z.tuple([id, id]), (p, agentId) => store.createConversation(p, agentId, store.settings().defaultPermission))
  handle('conversations:update', z.tuple([id, z.object({
    title: optional(z.string().trim().min(1).max(200)), model: optional(z.string().max(200).nullable()), effort: optional(z.string().max(40).nullable()), permission: optional(profile), draft: optional(z.string().max(500_000)), role: optional(id.nullable())
  }).strict()]), (c, patch) => store.updateConversation(c, patch))
  handle('conversations:delete', one, async (c) => {
    await agents.forget(c)
    s.memory.forgetConversation(store.conversation(c).projectId, c)
    store.deleteConversation(c)
  })
  handle('conversations:messages', z.tuple([id, z.number().nullable()]), (c, before) => store.messages(c, before))
  handle('conversations:activity', one, (c) => store.conversationEvents(c))
  handle('conversations:changes', one, (c) => store.changes(c))
  handle('conversations:attachment', one, (a) => agents.attachmentData(a))

  handle('conversations:isolate', one, (c) => agents.isolate(c))
  handle('conversations:compare', z.tuple([id, z.string().trim().min(1).max(500_000), z.array(z.object({ agentId: id, model: z.string().max(200).nullable() })).min(1).max(4)]), (p, prompt, entries) => agents.compare(p, prompt, entries))
  handle('copy:changes', one, (c) => agents.copyChanges(c))
  handle('copy:diff', z.tuple([id, path.min(1)]), (c, f) => agents.copyDiff(c, f))
  handle('copy:apply', z.tuple([id, z.boolean()]), (c, skip) => agents.applyCopy(c, skip))

  // Agents
  handle('agent:send', z.tuple([id, z.string().trim().min(1).max(500_000), z.array(attachment).max(10)]), (c, prompt, pending) => {
    // The turn reports its progress through events, so the call returns as soon as it has started.
    void agents.send(c, prompt, pending).catch((error: Error) => push('notice', { level: 'error', text: redact(error.message) }))
  })
  handle('activity:open', one, (c) => s.activity.open(c))
  handle('activity:follow', one, (c) => s.activity.follow(c))
  handle('activity:pin', z.tuple([z.boolean()]), (onTop) => s.activity.pin(onTop))
  handle('activity:file', z.tuple([path.min(1)]), (file) => s.activity.file(file))
  handle('orchestra:runs', one, (p) => s.orchestra.runs(p))
  handle('orchestra:start', z.tuple([id, slug, z.string().trim().min(1).max(100_000), profile]), (p, t, task, permission) => {
    root(p)
    return s.orchestra.start(p, t, task, permission)
  })
  handle('orchestra:stop', one, (r) => s.orchestra.stop(r))
  handle('orchestra:resume', z.tuple([id, id]), (r, p) => s.orchestra.resume(r, p))
  handle('agent:interrupt', one, (c) => agents.interrupt(c))
  handle('agent:running', none, () => agents.running())
  handle('agents:list', none, () => agents.list())
  handle('agents:refresh', none, async () => {
    // A program that was installed while the app is open may be in a folder that is new to the PATH.
    await loadShellEnv()
    await agents.refresh()
    void agents.connectAll()
    return agents.list()
  })
  handle('agents:expect', one, (a) => agents.expect(a))
  handle('local:state', none, () => agents.localState())
  handle('local:pull', z.tuple([localModel]), (m) => agents.local.pull(m))
  handle('local:cancel', z.tuple([localModel]), (m) => agents.local.cancel(m))
  handle('local:remove', z.tuple([localModel]), (m) => agents.local.remove(m))
  handle('agents:connect', one, (a) => agents.connect(a))
  handle('agents:disconnect', one, (a) => agents.disconnect(a))
  handle('agents:login', one, async (a) => {
    const result = await agents.login(a)
    if (result.url && result.url.startsWith('https://')) await shell.openExternal(result.url)
    return result
  })
  handle('agents:setApiKey', z.tuple([id, z.string().trim().min(8).max(1000).nullable()]), (a, key) => agents.setApiKey(a, key))
  handle('agents:handover', one, (c) => agents.handover(c))
  handle('agents:switch', z.tuple([id, id, z.string().max(200_000)]), (c, a, handover) => agents.switchAgent(c, a, handover))
  handle('approvals:list', none, () => agents.listApprovals())
  handle('approvals:resolve', z.tuple([id, z.enum(['once', 'session', 'commands', 'reject', 'cancel'])]), (a, decision) => agents.resolveApproval(a, decision))

  // Changes
  handle('changes:diff', one, (c) => {
    const { change, checkpoint } = store.change(c)
    return s.checkpoints.diff(checkpoint, change.path)
  })
  handle('changes:revert', z.tuple([id, z.boolean()]), async (c, force) => {
    const { change, checkpoint } = store.change(c)
    const result = await s.checkpoints.revert(checkpoint, checkpoint.root ?? root(change.projectId), change.path, change.kind, force)
    if (result.ok) {
      store.setReverted(c)
      push('turn:changes', { conversationId: change.conversationId, changes: store.changes(change.conversationId) })
    }
    return result
  })

  // Memory
  handle('memory:list', z.tuple([id, z.string().max(500), z.boolean()]), (p, q, archived) => s.memory.list(p, q, archived))
  handle('memory:create', z.tuple([id, memoryInput]), (p, input) => s.memory.create(p, input, 'user'))
  handle('memory:update', z.tuple([id, id, z.object({
    category: optional(z.enum(MEMORY_CATEGORIES)), title: optional(z.string().trim().min(1).max(300)), content: optional(z.string().trim().min(1).max(20_000)),
    pinned: optional(z.boolean()), archived: optional(z.boolean()), outdated: optional(z.boolean()), shared: optional(z.boolean())
  }).strict()]), (p, m, patch) => s.memory.update(p, m, patch))
  handle('memory:delete', z.tuple([id, id]), (p, m) => s.memory.remove(p, m))
  handle('memory:export', one, async (p) => {
    const { filePath } = await dialog.showSaveDialog(s.window()!, { defaultPath: `${project(p).name}-memory.json` })
    if (!filePath) return false
    const memories = s.memory.list(p, '', true).map(({ category, title, content, pinned, archived, outdated, shared, createdAt }) => ({ category, title, content, pinned, archived, outdated, shared, createdAt }))
    await writeFile(filePath, JSON.stringify({ format: 'linkit-memory', version: 1, memories }, null, 2))
    return true
  })
  handle('memory:import', one, async (p) => {
    const { filePaths } = await dialog.showOpenDialog(s.window()!, { filters: [{ name: 'Linkit memory', extensions: ['json'] }], properties: ['openFile'] })
    if (!filePaths[0]) return 0
    if (statSync(filePaths[0]).size > 20_000_000) throw new Error('That file is too large to import')
    const schema = z.object({ format: z.enum(['linkit-memory', 'neurodesk-memory']), memories: z.array(memoryInput).max(10_000) })
    const parsed = schema.safeParse(JSON.parse(await readFile(filePaths[0], 'utf8')))
    if (!parsed.success) throw new Error('That is not a Linkit memory export')
    s.memory.edit(p, (all) => {
      for (const m of parsed.data.memories) all.push(newMemory(p, m, 'import'))
    })
    return parsed.data.memories.length
  })

  handle('memory:importInstructions', one, (p) => importInstructions(s.memory, p, root(p)))
  handle('memory:similar', z.tuple([id, z.object({ title: z.string().max(300), content: z.string().max(20_000) })]), (p, input) => similarMemories(s.memory.list(p), input).slice(0, 3))

  // Extensions
  handle('mcp:secrets', none, () => agents.mcpSecrets())
  handle('mcp:setSecret', z.tuple([id, id, z.string().min(1).max(10_000).nullable()]), (server, name, value) => agents.setMcpSecret(server, name, value))
  handle('mcp:test', one, (server) => agents.testMcp(server))

  // Documents, pictures and speech
  const LIMIT = 50_000_000
  handle('documents:read', z.tuple([z.string().min(1).max(255), z.instanceof(Uint8Array).refine((d) => d.length <= LIMIT, 'is larger than 50 MB')]), (name, data) => s.media.read(name, data))
  handle('images:text', z.tuple([z.string().max(70_000_000)]), (data) => textInImage(Buffer.from(data, 'base64')))
  handle('screen:sources', none, () => screenSources())
  handle('screen:capture', one, (source) => captureSource(source))
  handle('speech:status', none, () => s.speech.status())
  handle('speech:install', none, () => s.speech.install())
  handle('speech:remove', none, () => s.speech.remove())
  handle('speech:arm', none, () => s.armMicrophone())
  // Ten minutes of sound at 16 kHz.
  handle('speech:transcribe', z.tuple([z.instanceof(Float32Array).refine((d) => d.length <= 9_700_000, 'is longer than ten minutes')]), (samples) => s.speech.transcribe(samples))

  // Processes
  handle('preview:external', z.tuple([id, z.string().max(4000)]), async (p, url) => {
    if (isLocalUrl(url)) return void shell.openExternal(url)
    if (!url.startsWith(`preview://${p}/`)) throw new Error('Only pages from this project or this computer can be opened')
    const problem = await shell.openPath(previewFile(root(p), url))
    if (problem) throw new Error(problem)
  })
  handle('processes:list', none, () => [...agents.processes(), ...terminals.list()])
  handle('processes:stop', z.tuple([z.enum(['agent', 'terminal', 'server']), id]), (what, target) => (what === 'agent' ? agents.endSession(target) : what === 'server' ? agents.servers.stop(target) : terminals.kill(target)))

  // Tasks and timeline
  handle('tasks:list', one, (p) => store.tasks(p))
  handle('tasks:create', z.tuple([id, taskInput]), (p, input) => store.createTask(p, input))
  handle('tasks:update', z.tuple([id, taskInput.extend({ status: z.enum(TASK_STATUSES), agentId: id.nullable(), conversationId: id.nullable() }).partial().strict()]), (t, patch) => store.updateTask(t, patch))
  handle('tasks:delete', one, (t) => store.deleteTask(t))
  handle('timeline:query', z.tuple([z.object({
    projectId: id, text: optional(z.string().max(200)), kind: optional(kind), agentId: optional(id), status: optional(z.enum(['running', 'waiting', 'done', 'failed', 'cancelled'])),
    since: optional(z.number()), before: optional(z.number()), limit: optional(z.number().int().min(1).max(500))
  }).strict()]), (q) => store.timeline(q))

  // Git
  handle('git:status', one, (p) => git.gitStatus(root(p)))
  handle('git:stage', z.tuple([id, z.array(path.min(1)).min(1).max(5000), z.boolean()]), (p, paths, staged) => git.gitStage(root(p), paths, staged))
  handle('git:commit', z.tuple([id, z.string().trim().min(1).max(20_000)]), async (p, message) => {
    await git.gitCommit(root(p), message)
    const now = Date.now()
    store.saveEvent({ id: crypto.randomUUID(), projectId: p, conversationId: null, turnId: null, agentId: null, kind: 'git', title: `Committed: ${message.split('\n')[0]}`, status: 'done', startedAt: now, endedAt: now, detail: {} })
  })
  handle('git:log', one, (p) => git.gitLog(root(p)))
  handle('git:branches', one, (p) => git.gitBranches(root(p)))
  handle('git:checkout', z.tuple([id, z.string().min(1).max(250).regex(/^[^-]/), z.boolean()]), (p, branch, create) => git.gitCheckout(root(p), branch, create))
  handle('git:diff', z.tuple([id, path.min(1), z.boolean()]), (p, f, staged) => git.gitDiff(root(p), f, staged))
  handle('git:sync', z.tuple([id, z.enum(['fetch', 'pull', 'push'])]), (p, action) => git.gitSync(root(p), action))
  handle('git:init', one, (p) => git.gitInit(root(p)))

  // Terminal
  const size = z.number().int().min(1).max(2000)
  handle('terminal:create', z.tuple([id.nullable(), size, size]), (p, cols, rows) => terminals.create(p, p ? root(p) : null, store.settings().terminalShell, cols, rows))
  handle('terminal:write', z.tuple([id, z.string().max(1_000_000)]), (t, data) => terminals.write(t, data))
  handle('terminal:resize', z.tuple([id, size, size]), (t, cols, rows) => terminals.resize(t, cols, rows))
  handle('terminal:kill', one, (t) => terminals.kill(t))

  // Logs and privacy
  handle('logs:list', none, () => log.list())
  handle('privacy:stats', none, async () => ({
    dataDir: s.dataDir, databaseBytes: statSync(store.db.path).size, checkpointBytes: await folderSize(join(s.dataDir, 'checkpoints')), attachmentBytes: await folderSize(join(s.dataDir, 'attachments')),
    conversations: store.count('conversations'), messages: store.count('messages'), memories: s.memory.count(), events: store.count('events'), encryptionAvailable: s.credentials.available
  }))
  handle('privacy:clear', z.tuple([z.enum(['conversations', 'memories', 'attachments', 'checkpoints'])]), async (what) => {
    if (agents.running().length > 0) throw new Error('Stop the running agent first')
    if (what === 'conversations') {
      for (const p of store.projects()) for (const c of store.conversations(p.id)) await agents.forget(c.id)
      store.clear('conversations')
      s.memory.clearHistory()
      await s.checkpoints.clear()
    } else if (what === 'attachments') {
      const { rm } = await import('node:fs/promises')
      await rm(join(s.dataDir, 'attachments'), { recursive: true, force: true })
    } else {
      store.clear(what)
      if (what === 'memories') s.memory.clearMemories()
      if (what === 'checkpoints') await s.checkpoints.clear()
    }
  })
  handle('privacy:export', none, async () => {
    const { filePath } = await dialog.showSaveDialog(s.window()!, { defaultPath: 'linkit-export.json' })
    if (!filePath) return false
    const data = store.projects().map((p) => ({
      project: p, memories: existsSync(p.path) ? s.memory.list(p.id, '', true) : store.databaseMemories(p.id), tasks: store.tasks(p.id),
      conversations: store.conversations(p.id).map((c) => ({ ...c, messages: store.messages(c.id, null, 1_000_000), events: store.conversationEvents(c.id, 1_000_000), changes: store.changes(c.id) }))
    }))
    await writeFile(filePath, JSON.stringify({ format: 'linkit-export', version: 1, exportedAt: new Date().toISOString(), settings: store.settings(), data }, null, 2))
    return true
  })
}
