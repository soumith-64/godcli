// Makes the animated film, docs/media/film.mp4, and its short version film.webp, from the frames of record.mjs. Every picture is drawn for its exact
// moment, so the result does not depend on how fast this computer is. Needs ffmpeg.
//   node docs/media/src/trailer.mjs <frames folder> [second, second, ...]
// With seconds given, it only saves those pictures as still-<second>.png in the frames folder.
import { spawn, execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'

const FPS = 30
const WORKERS = 4
/** Seconds of film.mp4 that go into film.webp. */
const SHORT = [[3, 7.3], [7.7, 12.5], [29.6, 36.1], [38.6, 42.5], [43.2, 47.9], [53.6, 57.7], [64.4, 72.7]]
const dir = resolve(process.argv[2])
const stills = process.argv.slice(3).map(Number)
const media = resolve('docs/media')
const data = JSON.parse(readFileSync(join(dir, 'marks.json'), 'utf8'))
const fonts = [['Instrument', 'instrument-sans'], ['Mono', 'jetbrains-mono']].map(([name, id]) => `@font-face{font-family:${name};src:url(data:font/woff2;base64,${readFileSync(resolve(`node_modules/@fontsource-variable/${id}/files/${id}-latin-wght-normal.woff2`)).toString('base64')});font-weight:400 700}`).join('')
const html = readFileSync(join(import.meta.dirname, 'trailer.html'), 'utf8').replace('<style>', `<style>${fonts}`)

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {})
async function open() {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  page.on('pageerror', (error) => { throw error })
  await page.route('http://film/**', (route) => {
    const path = new URL(route.request().url()).pathname
    return path === '/' ? route.fulfill({ contentType: 'text/html', body: html }) : route.fulfill({ contentType: 'image/jpeg', body: readFileSync(join(dir, path.split('/').at(-1))) })
  })
  await page.goto('http://film/')
  await page.evaluate(() => Promise.all(['500 20px Instrument', '500 20px Mono'].map((f) => document.fonts.load(f))))
  return { page, length: await page.evaluate((data) => start(data), data) }
}

if (stills.length) {
  const { page, length } = await open()
  console.log(`${length.toFixed(1)} s`, await page.evaluate(() => SCENES.map((s) => +s.at.toFixed(1))))
  for (const t of stills) {
    await page.evaluate((t) => draw(t), t)
    await page.screenshot({ path: join(dir, `still-${t}.png`) })
  }
} else {
  const parts = await Promise.all(Array.from({ length: WORKERS }, async (_, w) => {
    const { page, length } = await open()
    const count = Math.round(length * FPS)
    const [from, to] = [Math.floor((count * w) / WORKERS), Math.floor((count * (w + 1)) / WORKERS)]
    const part = join(dir, `part-${w}.mp4`)
    const ffmpeg = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-', '-vf', 'scale=in_range=pc:out_range=tv', '-c:v', 'libx264', '-preset', 'medium', '-crf', '27', '-pix_fmt', 'yuv420p', part], { stdio: ['pipe', 'inherit', 'inherit'] })
    const done = new Promise((ok, fail) => ffmpeg.on('exit', (code) => (code ? fail(new Error(`ffmpeg ended with ${code}`)) : ok())))
    for (let i = from; i < to; i++) {
      await page.evaluate((t) => draw(t), i / FPS)
      ffmpeg.stdin.write(await page.screenshot({ type: 'jpeg', quality: 93 }))
    }
    ffmpeg.stdin.end()
    await done
    return part
  }))
  writeFileSync(join(dir, 'parts.txt'), parts.map((p) => `file '${p}'`).join('\n'))
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', join(dir, 'parts.txt'), '-c', 'copy', '-movflags', '+faststart', join(media, 'film.mp4')])
  // The silent, looping short version at the top of the README.
  const picked = SHORT.map(([from, to]) => `between(t,${from},${to})`).join('+')
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', join(media, 'film.mp4'), '-vf', `select='${picked}',setpts=N/${FPS}/TB,fps=15,scale=960:-2:flags=lanczos`, '-c:v', 'libwebp_anim', '-quality', '55', '-compression_level', '4', '-loop', '0', join(media, 'film.webp')])
}
await browser.close()
