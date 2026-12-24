// Drives the built app the way a person would. Uses the installed Claude Code and Codex programs with a
// scripted model behind them, so no account or tokens are involved. Run with `npm run e2e`.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron } from 'playwright-core'
import { anthropicServer, openaiServer } from '../fixtures/model-servers.ts'

const shots = process.env.E2E_SHOTS
const dir = mkdtempSync(join(tmpdir(), 'neurodesk-e2e-'))
const project = join(dir, 'orbit-api')
const home = join(dir, 'home')
mkdirSync(join(project, 'src/routes'), { recursive: true })
mkdirSync(join(home, '.codex'), { recursive: true })
writeFileSync(join(project, 'README.md'), '# Orbit API\n\nA small service that tracks satellites.\n')
writeFileSync(join(project, 'package.json'), '{\n  "name": "orbit-api",\n  "type": "module"\n}\n')
writeFileSync(join(project, 'src/server.ts'), "import { createServer } from 'node:http'\nimport { satellites } from './routes/satellites'\n\nconst port = Number(process.env.PORT ?? 8080)\n\n// Every route returns JSON.\ncreateServer((req, res) => {\n  if (req.url === '/satellites') return satellites(req, res)\n  res.writeHead(404).end()\n}).listen(port)\n")
writeFileSync(join(project, 'src/routes/satellites.ts'), "import type { IncomingMessage, ServerResponse } from 'node:http'\n\nconst known = ['Aryabhata', 'Rohini']\n\nexport function satellites(_req: IncomingMessage, res: ServerResponse) {\n  res.end(JSON.stringify(known))\n}\n")
const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: project })
git('init', '-q', '-b', 'main')
git('add', '-A')
git('commit', '-qm', 'Start')

const target = join(project, 'src/routes/health.ts')
const claude = await anthropicServer([
{ tool: 'TaskCreate', input: { subject: 'Read the server', description: 'Find where routes are handled' } },
  { tool: 'TaskCreate', input: { subject: 'Add a health route', description: 'Return ok' } },
  { tool: 'TaskUpdate', input: { taskId: '1', status: 'completed' } },
  { tool: 'TaskUpdate', input: { taskId: '2', status: 'in_progress' } },
  { tool: 'Read', input: { file_path: join(project, 'src/server.ts') } },
  { tool: 'Write', input: { file_path: target, content: "import type { ServerResponse } from 'node:http'\n\nexport function health(res: ServerResponse) {\n  res.end(JSON.stringify({ ok: true }))\n}\n" } },
  { text: 'I added a health route in `src/routes/health.ts`. It returns:\n\n```json\n{ "ok": true }\n```\n\nThe server does not call it yet:\n\n1. Import `health` in `src/server.ts`.\n2. Return it for `/health`.' }
])
const patch = "*** Begin Patch\n*** Update File: src/server.ts\n@@\n import { satellites } from './routes/satellites'\n+import { health } from './routes/health'\n@@\n createServer((req, res) => {\n+  if (req.url === '/health') return health(res)\n   if (req.url === '/satellites') return satellites(req, res)\n*** End Patch"
const codex = await openaiServer([{ tool: 'apply_patch', input: { patch } }, { text: 'The server now answers `/health`.' }])
writeFileSync(join(home, '.codex/config.toml'), `model = "gpt-6.3-astra"\nmodel_provider = "local"\n[model_providers.local]\nname = "local"\nbase_url = "${codex.url}/v1"\nwire_api = "responses"\n`)

const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC|OPENAI|CODEX|GEMINI|GOOGLE|ELECTRON)/.test(k)))
Object.assign(env, { HOME: home, SHELL: '/bin/bash', NEURODESK_DATA_DIR: join(dir, 'data'), CODEX_HOME: join(home, '.codex'), ANTHROPIC_BASE_URL: claude.url, ANTHROPIC_API_KEY: 'test-key-for-local-server', NO_PROXY: '127.0.0.1', DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', TZ: 'Asia/Kolkata' })

const errors = []
async function launch() {
  const app = await electron.launch({ args: [resolve('.'), ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])], env })
  await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, project)
  const page = await app.firstWindow()
  page.setDefaultTimeout(20_000)
  page.on('pageerror', (e) => errors.push(e.stack ?? e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  return { app, page }
}
const step = (name) => console.log(`- ${name}`)
let { app, page } = await launch()
const shot = async (name) => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }) }
const button = (name, exact = false) => page.getByRole('button', { name, exact })

try {
  step('first launch and onboarding')
  await page.getByText('Welcome to NeuroDesk AI').waitFor()
  await shot('01-welcome')
  for (let i = 0; i < 5; i++) {
    await button('Continue').click()
    if (i === 1) {
      await page.getByRole('radio', { name: /Claude Code.*Version/ }).waitFor()
      await shot('02-agents-found')
    }
  }
  await button('Open folder…').click()
  await button(/orbit-api is open/).waitFor()
  await button('Finish').click()
  await page.getByRole('heading', { name: 'orbit-api' }).waitFor()
  await page.waitForTimeout(700)
  await shot('03-home')

  step('open, edit and save a file')
  await page.getByRole('tree').getByRole('button', { name: 'README.md', exact: true }).click()
  await page.locator('.monaco-editor .view-lines').waitFor()
  await page.locator('.monaco-editor .view-lines').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('Edited in NeuroDesk.')
  await page.getByRole('button', { name: /Close README.md, unsaved/ }).waitFor()
  await page.keyboard.press('Control+s')
  await page.getByRole('button', { name: 'Close README.md', exact: true }).waitFor()
  assert.match(readFileSync(join(project, 'README.md'), 'utf8'), /Edited in NeuroDesk\.$/)

  step('notice a change made outside the app')
  writeFileSync(join(project, 'README.md'), '# Changed elsewhere\n')
  await page.locator('.view-lines', { hasText: 'Changed elsewhere' }).waitFor()

  step('run a command in the terminal')
  await button('Terminal', true).click()
  await page.locator('.xterm-helper-textarea').waitFor({ state: 'attached' })
  await page.waitForTimeout(800)
  await page.keyboard.type('echo $((6*7)) > terminal.txt\n')
  for (let i = 0; i < 40 && !existsSync(join(project, 'terminal.txt')); i++) await page.waitForTimeout(100)
  assert.equal(readFileSync(join(project, 'terminal.txt'), 'utf8').trim(), '42')
  await page.getByRole('tree').getByRole('button', { name: 'src', exact: true }).click()
  await page.getByRole('tree').getByRole('button', { name: 'server.ts', exact: true }).click()
  await page.locator('.view-lines', { hasText: 'createServer' }).waitFor()
  await page.waitForTimeout(600)
  await shot('04-editor-terminal')
  await button('Terminal', true).first().click()

  step('talk to the real Claude Code and approve an edit')
  await button('New conversation').first().click()
  const message = page.getByRole('textbox', { name: 'Message' })
  await message.fill('Add a health check route that returns ok.')
  await shot('05-composer')
  await message.press('Enter')
  await page.getByRole('region', { name: 'Approval needed' }).waitFor()
  await page.waitForTimeout(700)
  await shot('06-approval')
  await page.getByText('Plan, 1 of 2 done').waitFor()
  assert.equal(existsSync(target), false, 'nothing is written before approval')
  await button('Approve once').click()
  await page.getByText('The server does not call it yet').waitFor()
  assert.equal(existsSync(target), true)
  await page.getByRole('region', { name: 'Changed files' }).waitFor()
  await page.waitForTimeout(700)
  await shot('07-claude-done')

  step('review the change')
  await page.getByRole('region', { name: 'Changed files' }).getByRole('button', { name: /health\.ts/ }).click()
  await page.locator('.monaco-diff-editor .view-lines', { hasText: 'export function health' }).first().waitFor()
  await shot('08-diff')
  await page.getByRole('tab', { name: /Add a health check/ }).click()

  step('hand over to the real Codex and continue')
  await button('Switch agent').click()
  await page.getByRole('menuitem', { name: 'Codex' }).click()
  const note = page.getByRole('textbox', { name: 'Handover note' })
  await note.waitFor()
  assert.match(await note.inputValue(), /src\/routes\/health\.ts \(added/)
  await shot('09-handover')
  await button('Switch and continue').click()
  await button('Approve once').click()
  await page.getByText('The server now answers').waitFor()
  assert.match(readFileSync(join(project, 'src/server.ts'), 'utf8'), /return health\(res\)/)
  assert.match(JSON.stringify(codex.requests[0].input), /Handover from Claude Code/)
  await page.waitForTimeout(900)
  await shot('10-codex')

  step('undo one change')
  const last = page.getByRole('region', { name: 'Changed files' }).last()
  await last.getByRole('button', { name: /server\.ts/ }).hover()
  await last.getByRole('button', { name: 'Undo this change' }).click()
  await button('Undo change').click()
  await last.getByText('undone').waitFor()
  assert.doesNotMatch(readFileSync(join(project, 'src/server.ts'), 'utf8'), /health/)

  step('memory, tasks, history, agents and settings')
  for (const [name, text] of [['Shared memory', 'Add a health check route'], ['Tasks', 'To do'], ['History', 'Switched from Claude Code to Codex'], ['Agents', 'Claude Code'], ['Settings', 'Follow agent']]) {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name, exact: true }).click()
    await page.getByRole('main').getByText(text).first().waitFor()
    await page.waitForTimeout(250)
    await shot(`11-${name.toLowerCase().replace(' ', '-')}`)
  }
  await button('Source control').first().click()
  await page.getByRole('heading', { name: 'Changes', exact: true }).waitFor()

  step('close, reopen and find everything still there')
  await app.close()
  ;({ app, page } = await launch())
  await page.getByRole('tab', { name: /Add a health check/ }).click()
  await page.getByText('The server now answers').waitFor()
  await page.getByText('Codex took over').waitFor()
  await page.getByText('Add a health check route that returns ok.').first().waitFor()

  step('the window has no Node access and refuses unknown calls')
  const probe = await page.evaluate(async () => ({ node: typeof globalThis.require + typeof globalThis.process, unknown: await window.neurodesk.invoke('fs:readAnything').then(() => 'allowed', () => 'refused'), escape: await window.neurodesk.invoke('projects:list').then((p) => window.neurodesk.invoke('files:read', p[0].id, '../../etc/passwd')).then(() => 'allowed', () => 'refused') }))
  assert.deepEqual(probe, { node: 'undefinedundefined', unknown: 'refused', escape: 'refused' })

  if (shots) {
    await page.evaluate(() => window.neurodesk.invoke('settings:set', { colorMode: 'light', season: 'monsoon' }))
    await page.reload()
    await page.getByText('The server now answers').waitFor()
    await page.waitForTimeout(900)
    await shot('12-light')
  }
  assert.deepEqual(errors, [])
  console.log('All steps passed')
} catch (error) {
  if (shots) await page.screenshot({ path: join(shots, 'failure.png') }).catch(() => {})
  console.error(error, errors)
  process.exitCode = 1
} finally {
  await app.close().catch(() => {})
  await Promise.all([claude.close(), codex.close()])
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
