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
import { directServer } from '../../../tests/fixtures/direct-server.ts'
import { slowly } from './slowly.mjs'

const out = resolve(process.argv[2])
// Extra sharpness for the parts the trailer moves close to.
const SCALE = 1.5
mkdirSync(out, { recursive: true })
const dir = mkdtempSync(join(tmpdir(), 'linkit-film-'))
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
put('style.css', `h1 {
  color: #b4431f;
  font: 700 38px Georgia, serif;
}
a {
  display: block;
  margin: 12px 0;
  padding: 16px 20px;
  border-radius: 14px;
  background: #f6ddc4;
  color: #5b2410;
  text-decoration: none;
}
[hidden] {
  display: none;
}
button, input {
  margin: 6px 0;
  padding: 10px 14px;
  border: 1px solid #d9a988;
  border-radius: 10px;
  font: inherit;
}
li {
  margin: 10px 0;
}
body {
  margin: 28px;
  line-height: 1.5;
  color: #3d2417;
  background: #fff6ea;
  font-family: sans-serif;
}
`)
put('recipes/dosa.html', '<link rel="stylesheet" href="../style.css">\n<h1>Masala dosa</h1>\n<ul>\n  <li>Rice</li>\n  <li>Urad dal</li>\n  <li>Potatoes</li>\n</ul>\n')
put('recipes/payasam.html', '<h1>Payasam</h1>\n')
const git = (...args) => execFileSync('git', ['-c', 'user.name=Demo', '-c', 'user.email=demo@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: project })
git('init', '-q', '-b', 'main')
git('add', '-A')
git('commit', '-qm', 'Start')

const RULE = 'Always write amounts by the handful, never in grams.'
const claudeModel = await anthropicServer([
  { tool: 'Read', input: { file_path: join(project, 'recipes/dosa.html') } },
  { tool: 'Write', input: { file_path: join(project, 'recipes/lemon-rice.html'), content: '<link rel="stylesheet" href="../style.css">\n<h1>Lemon rice</h1>\n<ul>\n  <li>4 handfuls of cooked rice</li>\n  <li>1 handful of peanuts</li>\n  <li>Juice of one lemon</li>\n</ul>\n' } },
  { text: 'I added the lemon rice recipe, with every amount **by the handful**.' },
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
  { text: 'I wrote `about.html`. It opens with **a story** about Sunday lunches, then links back to the recipes.' },
  { tool: 'Write', input: { file_path: join(project, 'search.js'), content: "const box = document.createElement('input')\nbox.placeholder = 'Search recipes'\nbox.setAttribute('aria-label', 'Search recipes')\nbox.oninput = () => {\n  for (const link of document.querySelectorAll('a')) {\n    link.hidden = !link.textContent.toLowerCase().includes(box.value.toLowerCase())\n  }\n}\ndocument.querySelector('h1').after(box)\n" } },
  { tool: 'Edit', input: { file_path: join(project, 'index.html'), old_string: '    <script src="dark-mode.js"></script>', new_string: '    <script src="dark-mode.js"></script>\n    <script src="search.js"></script>' } },
  { text: 'The home page has a search box. Typing hides the recipes that do not match.' }
])
const claude = await slowly(claudeModel)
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
const chutney = `*** Begin Patch
*** Add File: recipes/tomato-chutney.html
+<link rel="stylesheet" href="../style.css">
+<h1>Tomato chutney</h1>
+<ul>
+  <li>2 handfuls of tomatoes</li>
+  <li>Half a handful of dry chillies</li>
+  <li>A pinch of mustard seeds</li>
+</ul>
*** End Patch`
const codexModel = await openaiServer([{ tool: 'apply_patch', input: { patch: chutney } }, { text: 'The tomato chutney recipe is ready. The amounts are in handfuls, as you asked before.' },
  { tool: 'apply_patch', input: { patch } }, { text: 'Done. The page now loads the button, and dark mode has its own colours.' },
  { tool: 'apply_patch', input: { patch: about } }, { text: 'I wrote `about.html`. It is **a short list** of facts, so visitors can read it at a glance.' },
  { text: 'OK. The search box works from the keyboard, has a name for screen readers, and ignores capital letters.' }])
const codex = await slowly(codexModel)
const googleModel = await directServer([{ text: 'By the handful, never in grams. The lemon rice and tomato chutney recipes already follow that.' },
  { tool: 'write_file', input: { path: 'about.html', content: '<h1>Cook with us</h1>\n<p>Which dish did your grandmother make best? Send us the recipe.</p>\n' } },
  { text: 'I wrote `about.html`. It **asks a question**, so visitors want to join in.' },
  { text: '1. Builder: Add a search box to the home page. Put it in search.js and load it from index.html.' }], ['gemini-3.8-flash', 'gemini-3.5-flash-lite'])
const google = await slowly(googleModel, { before: 400, perEvent: 0 })
writeFileSync(join(home, '.codex/config.toml'), `model = "gpt-6.3-astra"\nmodel_provider = "local"\n[model_providers.local]\nname = "local"\nbase_url = "${codex.url}/v1"\nwire_api = "responses"\n`)

const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC|OPENAI|XAI|OLLAMA|COPILOT|CODEX|GEMINI|GOOGLE|ELECTRON)/.test(k)))
Object.assign(env, { HOME: home, SHELL: '/bin/bash', LINKIT_DATA_DIR: join(dir, 'data'), CODEX_HOME: join(home, '.codex'), ANTHROPIC_BASE_URL: claude.url, ANTHROPIC_API_KEY: 'test-key-for-local-server', NO_PROXY: '127.0.0.1', GOOGLE_GEMINI_BASE_URL: google.url, DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' })

const app = await electron.launch({ args: [resolve('.'), `--force-device-scale-factor=${SCALE}`, ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])], env })
await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, project)
// This machine may have no system key store, so filming brings its own, as the end-to-end test does.
await app.evaluate(({ safeStorage }) => Object.assign(safeStorage, { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s, 'utf8').reverse(), decryptString: (b) => Buffer.from(b).reverse().toString('utf8') }))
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
/** Where something is on the screen and when, so the trailer can move the camera to it. */
const boxes = {}
const look = async (name, locator) => {
  // Tab titles repeat the text of what they open, so anything as high as the tabs is passed over.
  let found
  for (let i = 0; i < 100 && !found; i++) {
    if (i) await wait(100)
    found = (await Promise.all((await locator.all()).map((l) => l.boundingBox()))).find((box) => box && box.y > 80)
  }
  if (!found) throw new Error(`${name} is not on the screen`)
  boxes[name] = { ...found, at: now() }
}
const mark = (name) => { marks.push({ name, at: now() }); console.log(name) }

try {
  await page.getByText('Welcome to Linkit AI').waitFor()
  const cdp = await page.context().newCDPSession(page)
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    const file = `${String(frames.length).padStart(5, '0')}.jpg`
    frames.push({ file, at: metadata.timestamp })
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
    writeFileSync(join(out, file), Buffer.from(data, 'base64'))
  })
  await pointer()
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, everyNthFrame: 1 })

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
  const byKey = page.getByRole('region', { name: 'Free to use' })
  await byKey.waitFor()
  await wait(1700)
  await click(byKey.getByRole('button', { name: 'Add key' }).first(), 300)
  await page.getByRole('textbox', { name: 'API key' }).waitFor()
  await page.keyboard.type('a-key-for-the-local-server', { delay: 25 })
  await wait(500)
  await click(page.getByRole('button', { name: 'Save key' }), 200)
  await page.getByText(/Gemini is connected/).waitFor()
  await wait(1200)
  mark('local')
  await click(button('Download models').first())
  await page.getByRole('dialog').getByText('Qwen 3, 4B').waitFor()
  await look('models', page.getByRole('dialog'))
  await wait(2600)
  await page.keyboard.press('Escape')
  await wait(500)

  // The heart of the app: one agent is told something once, and two others know it.
  const message = page.getByRole('textbox', { name: 'Message' })
  const go = (name) => click(page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name, exact: true }))
  const start = async (agent, text) => {
    await click(button('New conversation').first())
    if (agent) {
      await click(button(/^Agent: /))
      await click(page.getByRole('menuitem', { name: agent, exact: true }))
    }
    await click(message)
    await message.pressSequentially(text, { delay: 36 })
    await wait(400)
    await message.press('Enter')
  }
  /** The film may only show an agent knowing the rule if the app really gave it the note. */
  const told = (server, name) => { if (!JSON.stringify(server.requests.at(-1)).includes(RULE)) throw new Error(`${name} was not given the note`) }
  await click(button('Side panel'))
  const steps = () => click(button(/^\d+ steps?$/).last(), 200)
  mark('teach')
  await start(null, `${RULE} Add a lemon rice recipe.`)
  await look('told', page.getByText(RULE))
  await page.getByRole('region', { name: 'Approval needed' }).waitFor()
  await wait(1500)
  await click(button('Approve once'), 300)
  await page.getByRole('region', { name: 'Changed files' }).waitFor()
  await wait(900)
  await steps()
  await page.getByText(/^Remembered/).first().waitFor()
  await wait(400)
  await look('remembered', page.getByText(/^Remembered/).first())
  await wait(2200)
  mark('note')
  await go('Shared memory')
  await click(button('Close the right side'))
  await page.getByRole('main').getByText(RULE).last().waitFor()
  await look('note', page.getByRole('main').getByText(RULE, { exact: true }))
  await wait(2200)
  mark('file')
  await click(button('Open .linkit/MEMORY.md'))
  await page.getByRole('tab', { name: 'MEMORY.md' }).waitFor()
  const written = page.locator('.view-line', { hasText: '### Always write amounts' }).first()
  await written.waitFor()
  await look('text', written)
  await wait(2600)
  mark('second')
  await start('Codex', 'Add a tomato chutney recipe')
  await page.getByRole('region', { name: 'Approval needed' }).waitFor()
  told(codexModel, 'Codex')
  await wait(2200)
  await click(button('Approve once'), 300)
  await page.getByText('as you asked before').waitFor()
  await page.getByRole('region', { name: 'Changed files' }).waitFor()
  await wait(900)
  await steps()
  await page.getByText(/^Shared \d+ memor/).first().waitFor()
  await wait(400)
  await look('shared', page.getByText(/^Shared \d+ memor/).first())
  await look('chutney', page.getByText('as you asked before'))
  await wait(2400)
  mark('third')
  await start('Gemini', 'How do we write amounts here?')
  await page.getByText('already follow that').waitFor()
  told(googleModel, 'Gemini')
  await look('handful', page.getByText('already follow that'))
  await wait(2600)

  mark('flow')
  await go('Shared memory')
  await click(button('Close the right side'))
  const flow = page.getByRole('region', { name: 'How agents share what they learn' })
  await flow.getByText('Gemini').first().waitFor()
  await wait(500)
  await look('flow', flow)
  await wait(3200)

  mark('ask')
  await click(button('New conversation').first())
  await click(message)
  await message.pressSequentially('Add a dark mode button to my recipe website', { delay: 42 })
  await wait(500)
  await message.press('Enter')
  mark('work')
  await page.getByRole('region', { name: 'Approval needed' }).waitFor()
  mark('approve')
  await look('approval', page.getByRole('region', { name: 'Approval needed' }))
  await wait(2200)
  await click(button('Approve once'), 500)
  await page.getByText('Add the dark colours to').waitFor()
  await page.getByRole('region', { name: 'Changed files' }).waitFor()
  await wait(1900)

  mark('review')
  await click(page.getByRole('region', { name: 'Changed files' }).getByRole('button', { name: /dark-mode\.js/ }))
  await page.locator('.monaco-diff-editor .view-lines', { hasText: 'createElement' }).first().waitFor()
  await look('diff', page.locator('.monaco-diff-editor'))
  await wait(2400)
  await click(page.getByRole('tab', { name: /Add a dark mode/ }))
  await wait(500)

  mark('handover')
  await click(button('Switch agent'))
  await click(page.getByRole('menuitem', { name: 'Codex' }))
  await page.getByRole('textbox', { name: 'Handover note' }).waitFor()
  await wait(400)
  await look('handover', page.getByRole('dialog'))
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
  await look('undone', last)
  await wait(1500)

  mark('compare')
  await click(button('Agent panel'))
  if (await button('Close the right side').isVisible()) await click(button('Close the right side'))
  await click(page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Compare agents', exact: true }))
  const task = page.getByRole('textbox', { name: 'Task' })
  await click(task)
  await task.pressSequentially('Write a short About page', { delay: 42 })
  await click(page.getByRole('checkbox', { name: 'Gemini', exact: true }))
  await click(button('Start 3 agents'), 400)
  const [first, second, third] = ['Claude Code', 'Codex', 'Gemini'].map((name) => page.getByRole('region', { name, exact: true }))
  await first.getByText('1 file to apply').waitFor()
  await second.getByText('1 file to apply').waitFor()
  await third.getByText('1 file to apply').waitFor()
  await look('columns', first)
  await wait(2000)
  await click(first.getByRole('button', { name: 'Apply to project' }), 400)
  await first.getByText('the same as your project').waitFor()
  await wait(1500)

  mark('orchestra')
  await go('Orchestra')
  await click(page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Web preview', exact: true }))
  await go('Orchestra')
  await page.getByRole('radiogroup', { name: 'Team' }).waitFor()
  await wait(1500)
  await click(button('Teams', true))
  await wait(700)
  await click(button('Edit Build and check'))
  for (const [at, name] of [[1, 'Gemini'], [2, 'Claude Code'], [3, 'Codex']]) {
    await click(page.getByRole('combobox', { name: `Agent of member ${at}` }), 60)
    await click(page.getByRole('option', { name, exact: true }), 60)
  }
  await wait(600)
  await look('team', page.getByRole('list').last())
  await click(button('Save team'))
  mark('rules')
  await click(button('Rules', true))
  await wait(1900)
  await click(button('Play', true))
  const goal = page.getByLabel('Task for the team')
  await click(goal)
  await goal.pressSequentially('Add a search box to the recipe website', { delay: 36 })
  await wait(500)
  mark('team')
  await click(button('Start the team'), 300)
  const members = page.getByRole('list', { name: 'Team members' })
  await members.waitFor()
  await look('members', members)
  for (let i = 0; i < 2; i++) {
    await button('Approve once').waitFor()
    await wait(1300)
    await click(button('Approve once'), 200)
    await wait(300)
  }
  await page.getByText('Build and check. Finished').waitFor({ timeout: 40_000 })
  await page.getByText('ignores capital letters').waitFor()
  await look('checked', page.getByText('ignores capital letters'))
  await wait(2400)

  mark('memory')
  for (const [name, text] of [['Shared memory', 'Add a dark mode'], ['Tasks', 'To do'], ['History', 'Switched from Claude Code to Codex']]) {
    await click(page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name, exact: true }))
    await page.getByRole('main').getByText(text).first().waitFor()
    await wait(1700)
  }
  mark('end')
  await cdp.send('Page.stopScreencast')
  writeFileSync(join(out, 'marks.json'), JSON.stringify({ frames, marks, boxes }))
  console.log(`${frames.length} frames, ${(marks.at(-1).at - marks[0].at).toFixed(1)} s`)

  // Stills: the same conversation in light mode, and the settings page in each agent's colours.
  await page.evaluate(() => document.getElementById('film-pointer')?.remove())
  await page.getByRole('tab', { name: /Add a dark mode/ }).click()
  for (const theme of ['neurodesk', 'claude', 'codex', 'gemini', 'copilot', 'ollama']) {
    await page.evaluate((theme) => window.linkit.invoke('settings:set', { theme }), theme)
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
  await Promise.all([claude.close(), codex.close(), google.close()])
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
