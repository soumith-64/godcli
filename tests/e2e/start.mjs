// Starts the app the way the README says, with `npm start`, and waits for its first page. Unlike run.mjs this
// needs no agent programs, so it runs on every system.
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const windows = process.platform === 'win32'
const port = 9400 + (process.pid % 500)
// E2E_APP opens an installed or packaged app instead.
const packaged = process.env.E2E_APP
const flags = `--remote-debugging-port=${port}${process.env.CI && process.platform === 'linux' && !process.env.E2E_SANDBOX ? ' --no-sandbox' : ''}`
const child = spawn(packaged ? `"${packaged}" ${flags}` : `npm start -- -- ${flags}`, {
  shell: true, detached: !windows, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, LINKIT_DATA_DIR: mkdtempSync(join(tmpdir(), 'linkit-start-')) }
})
let output = ''
let ended = null
for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => (output = (output + data).slice(-8000)))
child.on('exit', (code) => (ended = code ?? 1))
const deadline = Date.now() + 240_000
let shown = false
while (!shown && ended === null && Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, 1000))
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null)
  if (!browser) continue
  shown = await browser.contexts()[0]?.pages()[0]?.getByText('Welcome to Linkit AI').waitFor({ timeout: 20_000 }).then(() => true, () => false)
  await browser.close().catch(() => {})
}
if (windows) spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'])
else try { process.kill(-child.pid, 'SIGKILL') } catch { /* It has already ended. */ }
if (!shown) console.error(`The first page did not appear.\n${output}`)
else console.log(`${packaged ? 'The packaged app opened' : 'npm start opened the app'} on ${process.platform}`)
process.exit(shown ? 0 : 1)
