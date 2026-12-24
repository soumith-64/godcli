// Films the real, built app for the README: the installed Claude Code and Codex programs run for real, with a
// scripted model behind them, so no account is used. Writes numbered JPEG frames and marks.json to the folder given.
//   npm run build && xvfb-run -a -s "-screen 0 1600x1000x24" node docs/media/src/record.mjs <empty folder>
// Then run docs/media/src/encode.mjs on that folder.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron } from 'playwright-core'
import { anthropicServer, openaiServer } from '../../../tests/fixtures/model-servers.ts'
import { slowly } from './slowly.mjs'

const out = resolve(process.argv[2])
mkdirSync(out, { recursive: true })
const dir = mkdtempSync(join(tmpdir(), 'neurodesk-film-'))
const project = join(dir, 'recipe-site')
const home = join(dir, 'home')
mkdirSync(join(project, 'recipes'), { recursive: true })
mkdirSync(join(home, '.codex'), { recursive: true })
const put = (path, text) => writeFileSync(join(project, path), text)
put('index.html', `<!doctype html>
<html lang="en">
  <head>
    <title>Grandma's recipes</title>
    <link rel="stylesheet" href="style.css">
  </head>
  <body>
    <h1>Grandma's recipes</h1>
    <a href="recipes/dosa.html">Masala dosa</a>
    <a href="recipes/payasam.html">Payasam</a>
  </body>
</html>
`)
put('style.css', 'body {\n  color: #222;\n  background: #fff;\n  font-family: sans-serif;\n}\n')
put('recipes/dosa.html', '<h1>Masala dosa</h1>\n')
put('recipes/payasam.html', '<h1>Payasam</h1>\n')
const git = (...args) => execFileSync('git', ['-c', 'user.name=Demo', '-c', 'user.email=demo@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: project })
git('init', '-q', '-b', 'main')
git('add', '-A')
git('commit', '-qm', 'Start')

const claude = await slowly(await anthropicServer([
  { tool: 'TaskCreate', input: { subject: 'Look at the page', description: 'Read the page and its styles' } },
  { tool: 'TaskCreate', input: { subject: 'Add a dark mode button', description: 'A small script the page can load' } },
  { tool: 'TaskUpdate', input: { taskId: '1', status: 'in_progress' } },
  { tool: 'Read', input: { file_path: join(project, 'index.html') } },
  { tool: 'TaskUpdate', input: { taskId: '1', status: 'completed' } },
  { tool: 'TaskUpdate', input: { taskId: '2', status: 'in_progress' } },
  { tool: 'Write', input: { file_path: join(project, 'dark-mode.js'), content: "const button = document.createElement('button')\nbutton.textContent = 'Dark mode'\nbutton.onclick = () => document.body.classList.toggle('dark')\ndocument.body.prepend(button)\n" } },
  { tool: 'TaskUpdate', input: { taskId: '2', status: 'completed' } },
  { text: 'I made the dark mode button in `dark-mode.js`.\n\nTwo small things are left:\n\n1. Load it from `index.html`.\n2. Add the dark colours to `style.css`.' },
  { tool: 'Write', input: { file_path: '{{folder}}/about.html', content: '<h1>About Grandma</h1>\n<p>She cooked for eleven people every Sunday, and never once used a measuring cup.</p>\n<a href="index.html">Back to the recipes</a>\n' } },
  { text: 'I wrote `about.html`. It opens with **a story** about Sunday lunches, then links back to the recipes.' }
]))
const patch = `*** Begin Patch
*** Update File: index.html
@@
     <a href="recipes/payasam.html">Payasam</a>
+    <script src="dark-mode.js"></script>
   </body>
*** Update File: style.css
@@
   font-family: sans-serif;
 }
+
+.dark {
+  color: #eee;
+  background: #161616;
+}
*** End Patch`
const about = `*** Begin Patch
*** Add File: about.html
+<h1>About these recipes</h1>
+<ul>
+  <li>All of them are vegetarian</li>
+  <li>Most take under an hour</li>
+</ul>
*** End Patch`
const codex = await slowly(await openaiServer([{ tool: 'apply_patch', input: { patch } }, { text: 'Done. The page now loads the button, and dark mode has its own colours.' },
  { tool: 'apply_patch', input: { patch: about } }, { text: 'I wrote `about.html`. It is **a short list** of facts, so visitors can read it at a glance.' }]))
writeFileSync(join(home, '.codex/config.toml'), `model = "gpt-6.3-astra"\nmodel_provider = "local"\n[model_providers.local]\nname = "local"\nbase_url = "${codex.url}/v1"\nwire_api = "responses"\n`)

const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC|OPENAI|XAI|OLLAMA|COPILOT|CODEX|GEMINI|GOOGLE|ELECTRON)/.test(k)))
Object.assign(env, { HOME: home, SHELL: '/bin/bash', NEURODESK_DATA_DIR: join(dir, 'data'), CODEX_HOME: join(home, '.codex'), ANTHROPIC_BASE_URL: claude.url, ANTHROPIC_API_KEY: 'test-key-for-local-server', NO_PROXY: '127.0.0.1', DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' })

const app = await electron.launch({ args: [resolve('.'), ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])], env })
await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, project)
const page = await app.firstWindow()
page.setDefaultTimeout(20_000)
const button = (name, exact = false) => page.getByRole('button', { name, exact })
const wait = (ms) => page.waitForTimeout(ms)

// A drawn pointer, because the system one is not part of the page.
const pointer = () => page.evaluate(() => {
  if (document.getElementById('film-pointer')) return
  const el = Object.assign(document.createElement('div'), { id: 'film-pointer' })
  el.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M5 2.5v17l4.6-4.2 2.9 6.4 2.9-1.3-2.9-6.3h6.2z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>'
  Object.assign(el.style, { position: 'fixed', left: '0', top: '0', zIndex: '2147483647', pointerEvents: 'none', transform: 'translate(720px,600px)', transition: 'transform 420ms cubic-bezier(.3,.7,.2,1)' })
  document.documentElement.append(el)
})
async function click(locator, pause = 180) {
  await locator.waitFor()
  const box = await locator.boundingBox()
  const [x, y] = [box.x + Math.min(box.width / 2, 120), box.y + box.height / 2]
  await page.evaluate(([x, y]) => { const el = document.getElementById('film-pointer'); if (el) el.style.transform = `translate(${x - 5}px,${y - 2}px)` }, [x, y])
  await wait(430 + pause)
  await locator.click()
}

const frames = []
const marks = []
const now = () => Date.now() / 1000
const mark = (name) => { marks.push({ name, at: now() }); console.log(name) }

try {
  await page.getByText('Welcome to NeuroDesk AI').waitFor()
  const cdp = await page.context().newCDPSession(page)
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    const file = `${String(frames.length).padStart(5, '0')}.jpg`
    frames.push({ file, at: metadata.timestamp })
    writeFileSync(join(out, file), Buffer.from(data, 'base64'))
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
  })
  await pointer()
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, everyNthFrame: 2 })

  mark('welcome')
  await wait(1500)
  for (let i = 0; i < 5; i++) {
    await click(button('Continue'), 100)
    if (i === 1) await page.getByRole('radio', { name: /Claude Code.*Version/ }).waitFor()
    await wait(750)
  }
  await click(button('Open folder…'))
  await button(/recipe-site is open/).waitFor()
  await click(button('Finish'))
  await page.getByRole('heading', { name: 'recipe-site' }).waitFor()
  await wait(900)

  mark('keys')
  await click(page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Agents', exact: true }))
  const byKey = page.getByRole('region', { name: 'With an API key' })
  await byKey.waitFor()
  await wait(1700)
  await click(byKey.getByRole('button', { name: 'Add key' }).first(), 300)
  await page.getByRole('textbox', { name: 'API key' }).waitFor()
  await wait(2000)
  await page.keyboard.press('Escape')
  await wait(500)

  mark('ask')
  await click(button('New conversation').first())
  const message = page.getByRole('textbox', { name: 'Message' })
  await click(message)
  await message.pressSequentially('Add a dark mode button to my recipe website', { delay: 42 })
  await wait(500)
  await message.press('Enter')
  mark('work')
  await page.getByRole('region', { name: 'Approval needed' }).waitFor()
  mark('approve')
  await wait(2200)
  await click(button('Approve once'), 500)
  await page.getByText('Add the dark colours to').waitFor()
  await page.getByRole('region', { name: 'Changed files' }).waitFor()
  await wait(1900)

  mark('review')
  await click(page.getByRole('region', { name: 'Changed files' }).getByRole('button', { name: /dark-mode\.js/ }))
  await page.locator('.monaco-diff-editor .view-lines', { hasText: 'createElement' }).first().waitFor()
  await wait(2400)
  await click(page.getByRole('tab', { name: /Add a dark mode/ }))
  await wait(500)

  mark('handover')
  await click(button('Switch agent'))
  await click(page.getByRole('menuitem', { name: 'Codex' }))
  await page.getByRole('textbox', { name: 'Handover note' }).waitFor()
  await wait(2600)
  await click(button('Switch and continue'), 400)
  await page.getByRole('region', { name: 'Approval needed' }).waitFor()
  await wait(1500)
  await click(button('Approve once'), 300)
  await page.getByText('dark mode has its own colours').waitFor()
  await wait(2000)

  mark('undo')
  const last = page.getByRole('region', { name: 'Changed files' }).last()
  await last.getByRole('button', { name: /style\.css/ }).hover()
  await click(last.getByRole('button', { name: 'Undo this change' }).last(), 400)
  await wait(900)
  await click(button('Undo change'), 300)
  await last.getByText('undone').waitFor()
  await wait(1500)

  mark('compare')
  await click(page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Compare agents', exact: true }))
  const task = page.getByRole('textbox', { name: 'Task' })
  await click(task)
  await task.pressSequentially('Write a short About page', { delay: 42 })
  await click(button('Start 2 agents'), 400)
  const [first, second] = [page.getByRole('region', { name: 'Claude Code' }), page.getByRole('region', { name: 'Codex' })]
  await first.getByText('1 file to apply').waitFor()
  await second.getByText('1 file to apply').waitFor()
  await wait(2000)
  await click(first.getByRole('button', { name: 'Apply to project' }), 400)
  await first.getByText('the same as your project').waitFor()
  await wait(1500)

  mark('memory')
  for (const [name, text] of [['Shared memory', 'Add a dark mode'], ['Tasks', 'To do'], ['History', 'Switched from Claude Code to Codex']]) {
    await click(page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name, exact: true }))
    await page.getByRole('main').getByText(text).first().waitFor()
    await wait(1700)
  }
  mark('end')
  await cdp.send('Page.stopScreencast')
  writeFileSync(join(out, 'marks.json'), JSON.stringify({ frames, marks }))
  console.log(`${frames.length} frames, ${(marks.at(-1).at - marks[0].at).toFixed(1)} s`)

  // Stills: the same conversation in light mode, and the settings page in each agent's colours.
  await page.evaluate(() => document.getElementById('film-pointer')?.remove())
  await page.getByRole('tab', { name: /Add a dark mode/ }).click()
  for (const theme of ['neurodesk', 'claude', 'codex', 'gemini', 'copilot', 'ollama']) {
    await page.evaluate((theme) => window.neurodesk.invoke('settings:set', { theme }), theme)
    await page.reload()
    await page.getByText('dark mode has its own colours').waitFor()
    await wait(900)
    await page.screenshot({ path: join(out, `theme-${theme}.png`) })
  }
} catch (error) {
  await page.screenshot({ path: join(out, 'failure.png') }).catch(() => {})
  console.error(error)
  process.exitCode = 1
} finally {
  await app.close().catch(() => {})
  await Promise.all([claude.close(), codex.close()])
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
