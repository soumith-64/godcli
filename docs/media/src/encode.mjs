// Turns the frames from record.mjs into the README's clips and the captioned tour video. Needs ffmpeg.
//   node docs/media/src/encode.mjs <frames folder>
import { execFile } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { chromium } from 'playwright-core'

const run = promisify(execFile)
const dir = resolve(process.argv[2])
const media = resolve('docs/media')
const { frames, marks } = JSON.parse(readFileSync(join(dir, 'marks.json'), 'utf8'))
const at = Object.fromEntries(marks.map((m) => [m.name, m.at]))
const start = at.welcome
const end = at.end

const CAPTIONS = [
  ['welcome', 'A short setup finds the AI helpers already on your computer.'],
  ['keys', 'Or paste one key and start, with nothing else to install.'],
  ['ask', 'Ask for what you want in plain words.'],
  ['work', 'Watch each step as it happens.'],
  ['approve', 'Nothing is written until you say yes.'],
  ['review', 'See exactly what changed. Green lines are new.'],
  ['handover', 'Hand the job to a different AI, with notes included.'],
  ['undo', 'Changed your mind? Undo a single file.'],
  ['compare', 'Ask two AIs at once and keep the answer you like.'],
  ['memory', 'Everything is remembered, on your own computer.']
]

// Screen frames arrive when something changes, so each one is held until the next.
const list = frames.filter((f) => f.at < end).map((f, i, all) => `file '${join(dir, f.file)}'\nduration ${((all[i + 1]?.at ?? end) - Math.max(f.at, i ? 0 : start)).toFixed(4)}`)
writeFileSync(join(dir, 'frames.txt'), list.join('\n'))

const font = readFileSync(resolve('node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2')).toString('base64')
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {})
const page = await browser.newPage({ viewport: { width: 1440, height: 100 } })
for (const [i, [, text]] of CAPTIONS.entries()) {
  await page.setContent(`<style>@font-face{font-family:I;src:url(data:font/woff2;base64,${font});font-weight:400 700}body{margin:0;height:100px;display:grid;place-items:center;background:#0c0c11;color:#f4f3fa;font:500 36px I}</style>${text}`)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: join(dir, `caption-${i}.png`) })
}
await browser.close()

const source = ['-f', 'concat', '-safe', '0', '-i', join(dir, 'frames.txt')]
const overlays = CAPTIONS.map(([name], i) => {
  const from = at[name] - start
  const to = CAPTIONS[i + 1] ? at[CAPTIONS[i + 1][0]] - start : 999
  return `[v${i}][${i + 1}:v]overlay=0:900:enable='between(t,${from.toFixed(2)},${to.toFixed(2)})'[v${i + 1}]`
})
const tour = run('ffmpeg', ['-v', 'error', '-y', ...source, ...CAPTIONS.flatMap((_, i) => ['-i', join(dir, `caption-${i}.png`)]),
  '-filter_complex', `[0:v]fps=24,pad=1440:1000:0:0:0x0c0c11[v0];${overlays.join(';')}`, '-map', `[v${CAPTIONS.length}]`,
  // A keyframe every half second lets the scrolling page move through the film smoothly.
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '29', '-g', '10', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', join(media, 'tour.mp4')])

// Looping clips for the README: [name, from, to, crop, width]
const CLIPS = [
  ['keys', at.keys + 1.1, at.ask, '1122:700:318:44', 1000],
  ['ask', at.ask + 2, at.review, '1122:856:318:44', 1000],
  ['review', at.review, at.handover, '1122:630:318:44', 1000],
  ['handover', at.handover, at.undo, '1440:900:0:0', 1200],
  ['undo', at.undo, at.compare, '1122:470:318:430', 1000],
  ['compare', at.compare + 1.1, at.memory, '1122:856:318:44', 1000],
  ['memory', at.memory + 1.1, end, '1122:700:318:44', 1000]
]
const clips = CLIPS.map(([name, from, to, crop, width]) => run('ffmpeg', ['-v', 'error', '-y', ...source, '-ss', (from - start).toFixed(2), '-t', (to - from).toFixed(2),
  '-vf', `fps=12,crop=${crop},scale=${width}:-2:flags=lanczos`, '-c:v', 'libwebp_anim', '-quality', '72', '-compression_level', '4', '-loop', '0', join(media, `${name}.webp`)]))
await Promise.all([tour, ...clips])

// The same conversation in each colour theme, fading from one to the next.
const themes = ['neurodesk', 'claude', 'codex', 'gemini', 'copilot', 'ollama', 'neurodesk']
const fades = themes.slice(1).map((_, i) => `[${i ? `x${i}` : '0'}][${i + 1}]xfade=duration=0.4:offset=${(i + 1) * 1.4 - 0.4}[x${i + 1}]`).join(';')
await run('ffmpeg', ['-v', 'error', '-y', ...themes.flatMap((t) => ['-loop', '1', '-framerate', '15', '-t', '1.8', '-i', join(dir, `theme-${t}.png`)]),
  '-filter_complex', `${fades};[x${themes.length - 1}]trim=duration=${(themes.length - 1) * 1.4},scale=1100:-2:flags=lanczos`, '-c:v', 'libwebp_anim', '-quality', '72', '-loop', '0', join(media, 'themes.webp')])
