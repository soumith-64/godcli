// Drives the built app the way a person would. Uses the installed Claude Code and Codex programs with a
// scripted model behind them, so no account or tokens are involved. Run with `npm run e2e`.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron } from 'playwright-core'
import axe from 'axe-core'
import { directServer } from '../fixtures/direct-server.ts'
import { anthropicServer, FIXTURE_EXTENSION, openaiServer } from '../fixtures/model-servers.ts'

const shots = process.env.E2E_SHOTS
const dir = mkdtempSync(join(tmpdir(), 'linkit-e2e-'))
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
  { text: 'I added a health route in `src/routes/health.ts`. It returns:\n\n```json\n{ "ok": true }\n```\n\nThe server does not call it yet:\n\n1. Import `health` in `src/server.ts`.\n2. Return it for `/health`.' },
  { tool: 'Write', input: { file_path: 'docs/usage.md', content: '# Usage\n\nCall `/satellites`.\n' } },
  { text: 'I wrote a short usage guide in `docs/usage.md`.' },
  { text: 'Here is a plan:\n\n- [ ] Validate the query string\n- [ ] Return 400 for bad input\n- [ ] Test both cases' },
  { tool: 'Write', input: { file_path: join(project, 'docs/passes.md'), content: '# Pass times\n\nThe next pass is at 21:40.\n' } },
  { tool: 'Bash', input: { command: 'for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16; do echo "link $i works"; sleep 0.5; done', description: 'Check the links' } },
  { text: 'The guide is in `docs/passes.md`, and its links work.' }
])
const patch = "*** Begin Patch\n*** Update File: src/server.ts\n@@\n import { satellites } from './routes/satellites'\n+import { health } from './routes/health'\n@@\n createServer((req, res) => {\n+  if (req.url === '/health') return health(res)\n   if (req.url === '/satellites') return satellites(req, res)\n*** End Patch"
const codex = await openaiServer([{ tool: 'apply_patch', input: { patch } }, { text: 'The server now answers `/health`.' }, { text: 'The README could list the `/satellites` route and what it returns.' }, { text: 'OK. The guide says what was asked and matches the code.' }])
writeFileSync(join(home, '.codex/config.toml'), `model = "gpt-6.3-astra"\nmodel_provider = "local"\n[model_providers.local]\nname = "local"\nbase_url = "${codex.url}/v1"\nwire_api = "responses"\n`)

const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC|OPENAI|XAI|OLLAMA|COPILOT|CODEX|GEMINI|META|GOOGLE|ELECTRON)/.test(k)))
Object.assign(env, { HOME: home, SHELL: '/bin/bash', LINKIT_DATA_DIR: join(dir, 'data'), CODEX_HOME: join(home, '.codex'), ANTHROPIC_BASE_URL: claude.url, ANTHROPIC_API_KEY: 'test-key-for-local-server', NO_PROXY: '127.0.0.1', DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', TZ: 'Asia/Kolkata' })

// A free Google key: its quickest model is silent, as Google's were when this was reported.
const google = await directServer([{ silent: true }, { text: 'Hello! What shall we build?' }, { text: 'Any time.' },
  { tool: 'write_file', input: { path: 'site/index.html', content: '<!doctype html>\n<html lang="en">\n  <head>\n    <title>Orbit</title>\n  </head>\n  <body>\n    <h1>Satellites above you</h1>\n    <p>Aryabhata and Rohini.</p>\n  </body>\n</html>\n' } },
  { tool: 'run_command', input: { command: 'for i in 1 2 3; do echo "check $i passed"; sleep 0.4; done' } }, { text: 'The page is ready.' },
  { tool: 'write_file', input: { path: 'serve.mjs', content: "import { createServer } from 'node:http'\nconst page = '<title>Pass times</title><h1>Next pass at 21:40</h1><script>missingFunction()</script>'\ncreateServer((_, res) => res.setHeader('Content-Type', 'text/html').setHeader('X-Frame-Options', 'DENY').end(page)).listen(0, '127.0.0.1', function () { console.log(`Ready on http://127.0.0.1:${this.address().port}/`) })\n" } },
  { tool: 'run_command', input: { command: 'node serve.mjs', background: true } }, { text: 'The server is running.' },
  { text: '1. Builder: Write a guide to the pass times. Put it in docs/passes.md and check its links.' }
], ['gemini-3.8-flash', 'gemini-3.5-flash-lite'])
env.GOOGLE_GEMINI_BASE_URL = google.url
env.OLLAMA_HOST = google.url

// With a real speech model at hand, the microphone is replaced by a recording and the whole path is tested.
const speech = process.env.E2E_SPEECH
if (speech) cpSync(speech, join(dir, 'data/speech/sherpa-onnx-whisper-base'), { recursive: true, filter: (f) => !f.endsWith('test_wavs') })
const microphone = speech ? ['--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${join(speech, 'test_wavs/0.wav')}`] : []

const errors = []
async function launch() {
  const packaged = process.env.E2E_APP
  const app = await electron.launch({ ...(packaged && { executablePath: resolve(packaged) }), args: [packaged ? `--user-data-dir=${join(dir, 'data')}` : resolve('.'), ...microphone, ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])], env })
  await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, project)
  const page = await app.firstWindow()
  // The same size everywhere, also on a small virtual screen, because the live view needs room.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 900))
  page.setDefaultTimeout(20_000)
  page.on('pageerror', (e) => errors.push(e.stack ?? e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  return { app, page }
}
const step = (name) => console.log(`- ${name}`)
let { app, page } = await launch()
const shot = async (name) => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }) }
/** Checks the page for barriers to people who use a keyboard or a screen reader. */
const accessible = async (where) => {
  await page.evaluate(`${axe.source}; void 0`)
  const { violations } = await page.evaluate(() => globalThis.axe.run({ include: [document], exclude: ['[data-glyph]'] }, // Agent marks work as logos and are named beside them.
     { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }))
  for (const v of violations) barriers.push(`${where}: ${v.id}, ${v.help}. ${v.nodes.slice(0, 3).map((n) => `${n.target} ${n.failureSummary?.split('\n')[1] ?? ''}`).join(' | ')}`)
}
const barriers = []
const button = (name, exact = false) => page.getByRole('button', { name, exact })

try {
  step('first launch and onboarding')
  await page.getByText('Welcome to Linkit AI').waitFor()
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
  await page.keyboard.type('Edited in Linkit.')
  await page.getByRole('tab', { name: /README.md ?, unsaved/ }).waitFor()
  await page.keyboard.press('Control+s')
  await page.getByRole('tab', { name: 'README.md', exact: true }).waitFor()
  assert.match(readFileSync(join(project, 'README.md'), 'utf8'), /Edited in Linkit\.$/)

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

  step('open and copy a link printed in the terminal')
  await app.evaluate(({ shell, clipboard }) => {
    globalThis.opened = []
    shell.openExternal = async (url) => void globalThis.opened.push(url)
    clipboard.writeText('before')
  })
  const link = `https://example.com/device/?code=ABCD-EFGH&long=${'x'.repeat(150)}`
  // Pieces, so that the address is only in the output and not in the command.
  await page.keyboard.type(`clear; printf '%s%s\\n' 'https:' '${link.slice(6)}'\n`)
  await page.waitForTimeout(900)
  const screen = await page.locator('.xterm-screen').boundingBox()
  const line = await page.locator('.xterm-rows > div').first().boundingBox()
  await page.mouse.move(screen.x + 60, screen.y + line.height / 2, { steps: 4 })
  await page.waitForTimeout(200)
  await page.mouse.click(screen.x + 60, screen.y + line.height / 2)
  await page.waitForTimeout(300)
  assert.deepEqual(await app.evaluate(() => globalThis.opened), [link], 'a click opens the whole address, also when it takes two lines')
  await page.mouse.click(screen.x + 60, screen.y + line.height / 2, { clickCount: 3 })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+c' : 'Control+c')
  await page.waitForTimeout(300)
  assert.match(await app.evaluate(({ clipboard }) => clipboard.readText()), /code=ABCD-EFGH/, 'the selection is copied')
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

  const go = (name) => page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name, exact: true }).click()

  step('compare two agents in separate copies and apply one answer')
  await go('Compare agents')
  await page.getByRole('textbox', { name: 'Task' }).fill('Write a usage guide.')
  assert.equal(await page.getByRole('checkbox', { checked: true }).count(), 2)
  await button('Start 2 agents').click()
  const [first, second] = [page.getByRole('region', { name: 'Claude Code' }), page.getByRole('region', { name: 'Codex' })]
  await second.getByText('could list the').waitFor()
  await first.getByText('1 file to apply').waitFor()
  await page.waitForTimeout(600)
  await shot('13-compare')
  assert.equal(existsSync(join(project, 'docs/usage.md')), false, 'the project is untouched until the person applies')
  await first.getByRole('button', { name: 'Apply to project' }).click()
  await first.getByText('the same as your project').waitFor()
  assert.match(readFileSync(join(project, 'docs/usage.md'), 'utf8'), /satellites/)

  step('break a goal down into tasks')
  await go('Tasks')
  await button('Break down a goal').click()
  await page.getByRole('textbox', { name: 'Goal' }).fill('Handle bad input')
  await button('Suggest tasks').click()
  await button('Add 3 tasks').click()
  await button('Added. Open tasks').click()
  await page.getByText('Return 400 for bad input').waitFor()

  step('attach a document and copy text out of an image')
  await button('New conversation').first().click()
  await page.locator('input[type=file]').setInputFiles([resolve('tests/fixtures/documents/plan.docx'), resolve('tests/fixtures/documents/error.png')])
  await page.getByText('plan.docx').waitFor()
  await button('Copy the text in error.png').click()
  await page.waitForFunction(() => document.querySelector('textarea[aria-label=Message]').value === 'Error: file not found')
  await shot('14-attachments')
  if (speech) {
    step('speak a message')
    await button('Speak your message').click()
    await page.waitForTimeout(7000)
    await button('Stop and write it down').click()
    await page.waitForFunction(() => document.querySelector('textarea[aria-label=Message]').value.length > 60, null, { timeout: 60_000 })
    console.log('  heard:', await page.getByRole('textbox', { name: 'Message' }).inputValue())
  }
  assert.equal(await page.evaluate(() => navigator.mediaDevices.getUserMedia({ video: true }).then(() => 'allowed', () => 'refused')), 'refused')

  step('split the view and the terminal')
  await page.getByRole('tree').getByRole('button', { name: 'package.json', exact: true }).click()
  await button('Move this tab to the right side').click()
  await page.getByRole('region', { name: 'Right side' }).locator('.view-lines', { hasText: 'orbit-api' }).waitFor()
  await page.getByText('plan.docx').waitFor()
  await button('Terminal', true).first().click()
  await button('Split terminal').click()
  await page.waitForFunction(() => document.querySelectorAll('.xterm-screen').length === 2)
  await page.waitForTimeout(600)
  await shot('15-split')
  await button('Running', true).click()
  await button('End').first().waitFor()
  await shot('16-running')
  await button('Join the two sides').click()

  step('add an extension and see its tools')
  await go('Settings')
  for (const name of ['Roles', 'Permission rules', 'Speaking', 'Memory']) {
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name, exact: true }).click()
    await accessible(`Settings, ${name}`)
    await shot(`18-${name.toLowerCase().replace(' ', '-')}`)
  }
  await go('Extensions')
  await button('Add extension').click()
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('greeter')
  await page.getByRole('textbox', { name: 'Command or web address' }).fill([FIXTURE_EXTENSION.command, ...FIXTURE_EXTENSION.args].join(' '))
  await button('Save and test').click()
  await page.getByText('1 tool: greet').waitFor()
  await shot('17-extensions')

  step('add a Google key, move on from a silent model, and stop at the free limit')
  // This machine has no system key store, so the test provides one.
  await app.evaluate(({ safeStorage }) => Object.assign(safeStorage, { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s, 'utf8').reverse(), decryptString: (b) => Buffer.from(b).reverse().toString('utf8') }))
  await button('Hide names').click()
  await button('Show names').click()
  await go('Agents')
  await page.locator('article', { hasText: 'called directly with a Google AI Studio key' }).getByRole('button', { name: 'Add key' }).click()
  await page.getByLabel('API key', { exact: true }).fill('free-key-for-local-server')
  await button('Save key').click()
  await page.getByText('Gemini is connected, with 2 models.').waitFor()
  await page.evaluate(() => window.linkit.invoke('settings:set', { defaultAgent: 'gemini-api', limitFallback: null, freeLimit: { on: true, flash: 2, lite: 1 } }))
  await page.reload()
  await button('New conversation').first().click()
  await page.getByRole('textbox', { name: 'Message' }).fill('hi')
  await button('Send').click()
  await page.getByRole('main').getByText('Waiting for gemini-3.5-flash-lite').waitFor()
  await page.getByText('What shall we build?').waitFor()
  await page.getByText('Counted by Linkit. Use of').waitFor()
  await shot('19-gemini')
  for (const text of ['thanks', 'ok']) {
    await page.getByRole('textbox', { name: 'Message' }).fill(text)
    await button('Send').click()
    await page.getByRole('main').getByText(text, { exact: true }).waitFor()
    await button('Send').waitFor()
  }
  await page.getByText('Today\'s free limit is over').first().waitFor()
  await accessible('Free limit')
  await shot('20-free-limit')
  await button('I have added balance').click()
  await page.getByText('The free limit is off').waitFor()
  step('shared memory is in the project folder, and snow falls around the message box')
  assert.match(readFileSync(join(project, '.linkit/MEMORY.md'), 'utf8'), /### Add a health check route/)
  assert.ok(readdirSync(join(project, '.linkit/history')).some((f) => readFileSync(join(project, '.linkit/history', f), 'utf8').includes('The server now answers')))
  await button('New conversation').first().click()
  await page.locator('[data-flurry=snow]').waitFor()
  await page.waitForTimeout(shots ? 12_000 : 500)
  await shot('21-snow')
  await button('Snow. Click for particles').click()
  await page.locator('[data-flurry=particles]').waitFor()
  await page.mouse.move(700, 640)
  await page.waitForTimeout(shots ? 1500 : 100)
  await shot('22-particles')
  await button('Particles. Click to turn off').click()
  await page.locator('[data-flurry]').waitFor({ state: 'detached' })
  await button('Let it snow').click()
  await go('Shared memory')
  await button('Open .linkit/MEMORY.md').click()
  await page.getByRole('tab', { name: 'MEMORY.md' }).waitFor()
  await page.waitForTimeout(800)
  await shot('23-memory-file')

  step('watch files and commands beside the conversation as the agent works')
  await button('New conversation').first().click()
  await page.getByRole('textbox', { name: 'Message' }).fill('Create a page with a heading')
  await page.getByRole('textbox', { name: 'Message' }).press('Enter')
  const live = page.getByRole('region', { name: 'Right side' })
  await live.getByText('Proposed. Not saved until you approve').waitFor()
  await live.getByRole('region', { name: 'Text of index.html' }).getByText('Satellites above you').waitFor()
  assert.equal(existsSync(join(project, 'site/index.html')), false)
  await page.waitForTimeout(400)
  await accessible('Live files')
  await shot('24-live-file')
  await button('Approve once').click()
  await live.getByText('Not run until you approve').waitFor()
  await button('Approve once').click()
  await live.getByText('check 1 passed').waitFor()
  await shot('25-live-command')
  await page.getByText('The page is ready.').waitFor()
  const frame = live.frameLocator('iframe')
  await frame.getByRole('heading', { name: 'Satellites above you' }).waitFor()
  await shot('27-preview-page')
  await live.getByRole('button', { name: 'Phone, 390 wide' }).click()
  assert.equal((await live.locator('iframe').boundingBox()).width, 390)
  writeFileSync(join(project, 'site/index.html'), '<title>Orbit</title><h1>Changed on disk</h1>')
  await frame.getByRole('heading', { name: 'Changed on disk' }).waitFor()
  await live.getByRole('button', { name: 'Full width' }).click()
  await button('Close the right side').click()
  await button('Show files and commands').click()
  await live.getByText('Finished').waitFor()
  await live.getByRole('button', { name: 'index.html' }).click()
  await live.getByText('Saved', { exact: true }).waitFor()
  await page.waitForTimeout(400)
  await shot('26-live-done')
  await button('Close the right side').click()
  await button('Show files and commands').click()
  await live.getByText('Finished').waitFor()
  await button('Close the right side').click()

  step('leave a web server running, show it, and hand an error on the page to the agent')
  await page.getByRole('textbox', { name: 'Message' }).fill('Serve the pass times')
  await page.getByRole('textbox', { name: 'Message' }).press('Enter')
  await button('Approve once').click()
  await button('Allow all commands here').click()
  await frame.getByRole('heading', { name: 'Next pass at 21:40' }).waitFor()
  await live.getByText('missingFunction is not defined').waitFor()
  await page.getByText('The server is running.').waitFor()
  await accessible('Web preview')
  await shot('28-preview-server')
  await live.getByRole('button', { name: 'Ask the agent to fix it' }).click()
  await page.waitForFunction(() => document.querySelector('textarea[aria-label=Message]')?.value.includes('missingFunction is not defined'))
  await page.getByRole('textbox', { name: 'Message' }).fill('')
  await button('Close the right side').click()
  // The scripted page is wrong on purpose.
  errors.splice(0, errors.length, ...errors.filter((e) => !e.includes('missingFunction')))

  step('coming back to the chat changes neither the tabs nor the agent at the top')
  const row = () => page.getByRole('tablist', { name: 'Open tabs' }).getByRole('tab').allInnerTexts()
  const top = () => page.getByRole('banner').innerText()
  const before = [await row(), (await top()).includes('Gemini')]
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Shared memory', exact: true }).click()
  assert.deepEqual([await row(), (await top()).includes('Gemini')], before)
  await page.getByRole('tab', { name: 'Create a page' }).click()
  assert.deepEqual([await row(), (await top()).includes('Gemini')], before)

  step('let a team of three agents work on one task, and watch it in its own window')
  await go('Orchestra')
  await button('Teams', true).click()
  await button('Edit Build and check').click()
  for (const [at, name] of [[1, 'Gemini'], [2, 'Claude Code'], [3, 'Codex']]) {
    await page.getByRole('combobox', { name: `Agent of member ${at}` }).click()
    await page.getByRole('option', { name, exact: true }).click()
  }
  await accessible('Team form')
  await shot('31-team')
  await button('Save team').click()
  await page.getByText('ready-made, changed by you').waitFor()
  await button('Rules', true).click()
  await page.getByLabel('Rule files').setInputFiles({ name: 'house.md', mimeType: 'text/markdown', buffer: Buffer.from('# House style\n\n- Write short sentences.') })
  await button('House style', true).click()
  await page.getByText('Write short sentences.').waitFor()
  await shot('32-rules')
  await button('Play', true).click()
  await page.getByRole('combobox', { name: 'Permissions' }).click()
  await page.getByRole('option', { name: 'Allow commands' }).click()
  await page.getByLabel('Task for the team').fill('Write a short guide to the pass times')
  await accessible('Orchestra')
  await shot('33-orchestra')
  const opened = app.waitForEvent('window')
  await button('Start the team').click()
  await button('Watch in its own window').click()
  const watch = await opened
  watch.on('pageerror', (e) => errors.push(e.stack ?? e.message))
  watch.setDefaultTimeout(20_000)
  await watch.getByRole('status').getByText('Running', { exact: true }).or(watch.getByText('Running', { exact: true })).first().waitFor()
  if (shots) await watch.screenshot({ path: join(shots, '34-activity.png') })
  await watch.getByRole('heading', { name: 'Claude Code' }).waitFor()
  await page.getByRole('list', { name: 'Team members' }).getByText('Builder').waitFor()
  await shot('35-orchestra-working')
  await watch.getByRole('button', { name: 'docs/passes.md' }).first().click()
  await page.getByRole('tab', { name: 'passes.md' }).waitFor()
  await go('Orchestra')
  await page.getByText('Build and check. Finished').waitFor({ timeout: 40_000 })
  await page.getByText('matches the code').waitFor()
  await accessible('Orchestra finished')
  await shot('36-orchestra-done')
  await watch.close()
  await button('Open conversation').click()
  await page.getByText(/for every agent$/).last().waitFor()
  await shot('37-notes')

  step('see the free ways in, and the local models that suit this computer')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Agents', exact: true }).click()
  // One button installs an agent and then opens its sign-in. The window is told of a fresh installation, because nothing is really installed here.
  const account = page.getByRole('region', { name: 'Sign in with your account' }).getByRole('article', { name: 'Claude Code' })
  await account.waitFor()
  await accessible('Agents')
  await shot('38-accounts')
  const real = await page.evaluate(() => window.linkit.invoke('agents:list'))
  const tell = (change) => app.evaluate(({ BrowserWindow }, list) => BrowserWindow.getAllWindows()[0].webContents.send('agents:updated', list), real.map((a) => (a.id === 'claude' ? { ...a, ...change } : a)))
  const fresh = { connected: false, installHelp: { command: `echo done > ${join(dir, 'installed.txt')}`, url: '' } }
  await tell({ ...fresh, installed: false, auth: 'unknown' })
  await account.getByRole('button', { name: 'Install and sign in' }).click()
  await page.getByText('bash 2').waitFor()
  for (let i = 0; i < 50 && !existsSync(join(dir, 'installed.txt')); i++) await page.waitForTimeout(100)
  await tell({ ...fresh, installed: true, auth: 'signed-out' })
  await page.getByText('bash 3').waitFor()
  await account.getByRole('button', { name: 'Sign in', exact: true }).waitFor()
  await shot('39-signing-in')
  assert.equal(readFileSync(join(dir, 'installed.txt'), 'utf8').trim(), 'done')
  await tell({})
  // The install line of an agent is not the command that starts it.
  await button('Add agent').click()
  await page.getByLabel('Name', { exact: true }).fill('Muse')
  await page.getByLabel('Command that starts it in protocol mode').fill(`echo ran > ${join(dir, 'added.txt')} && echo done`)
  await page.getByRole('alert').getByText('This line installs a program.').waitFor()
  assert.equal(await page.getByRole('dialog').getByRole('button', { name: 'Add agent' }).isDisabled(), true)
  await accessible('Install line typed as a command')
  await shot('40-install-line')
  await button('Run in terminal').click()
  for (let i = 0; i < 50 && !existsSync(join(dir, 'added.txt')); i++) await page.waitForTimeout(100)
  assert.equal(readFileSync(join(dir, 'added.txt'), 'utf8').trim(), 'ran')
  await page.getByRole('region', { name: 'Free to use' }).getByText('OpenRouter allows 50 requests a day').waitFor()
  await page.waitForTimeout(400)
  await shot('29-free')
  await button('Download models').click()
  await page.getByRole('dialog').getByText('Qwen 3, 4B').waitFor()
  await page.getByRole('region', { name: 'Anthropic' }).getByText('Claude cannot be downloaded').waitFor()
  await button(/^Show \d+ that (is|are) too large/).click()
  await page.getByRole('dialog').getByText('GPT-OSS 120B').waitFor()
  await button('Hide models that are too large').click()
  await page.waitForTimeout(300)
  await accessible('Local models')
  await shot('30-local-models')
  await page.getByRole('dialog').getByRole('listitem').filter({ hasText: 'Qwen 3, 4B' }).getByRole('button', { name: 'Download' }).click()
  await page.keyboard.press('Escape')

  step('memory, tasks, history, agents and settings')
  for (const [name, text] of [['Shared memory', 'Add a health check route'], ['Tasks', 'To do'], ['History', 'Switched from Claude Code to Codex'], ['Agents', 'Claude Code'], ['Settings', 'Follow agent']]) {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name, exact: true }).click()
    await page.getByRole('main').getByText(text).first().waitFor()
    await page.waitForTimeout(250)
    await accessible(name)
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
  const probe = await page.evaluate(async () => ({ node: typeof globalThis.require + typeof globalThis.process, unknown: await window.linkit.invoke('fs:readAnything').then(() => 'allowed', () => 'refused'), escape: await window.linkit.invoke('projects:list').then((p) => window.linkit.invoke('files:read', p[0].id, '../../etc/passwd')).then(() => 'allowed', () => 'refused') }))
  assert.deepEqual(probe, { node: 'undefinedundefined', unknown: 'refused', escape: 'refused' })

  if (shots) {
    await page.evaluate(() => window.linkit.invoke('settings:set', { colorMode: 'light', season: 'monsoon' }))
    await page.reload()
    await page.getByText('The server now answers').waitFor()
    await page.waitForTimeout(900)
    await shot('12-light')
  }
  assert.deepEqual(barriers, [])
  assert.deepEqual(errors, [])
  console.log('All steps passed')
} catch (error) {
  if (shots) await page.screenshot({ path: join(shots, 'failure.png') }).catch(() => {})
  console.error(error, errors)
  process.exitCode = 1
} finally {
  await app.close().catch(() => {})
  await Promise.all([claude.close(), codex.close(), google.close()])
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
