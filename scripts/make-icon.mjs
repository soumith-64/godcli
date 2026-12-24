// Draws build/icon.png from NeuroDesk's own mark. electron-builder makes the .icns and .ico files from it.
import { chromium } from 'playwright-core'
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<defs><radialGradient id="a" cx="25%" cy="10%" r="95%"><stop stop-color="#2a2550"/><stop offset=".6" stop-color="#14131f"/><stop offset="1" stop-color="#0c0c11"/></radialGradient></defs>
<rect x="100" y="100" width="824" height="824" rx="186" fill="url(#a)"/>
<g transform="translate(224 224) scale(24)" fill="none" stroke-linecap="round" stroke-width="2.3">
<path d="M6.2 17.4V8.3c0-2.6 3-3.7 4.6-1.7l2.4 3 2.4 3.2c1.5 1.9 2.2 3.6 2.2 3.6" stroke="#8B7CF6"/><path d="M17.8 6.6v5.2" stroke="#7DB2FF"/>
<circle cx="6.2" cy="18" r="2.9" fill="#8B7CF6"/><circle cx="17.8" cy="5.6" r="2.4" fill="#7DB2FF"/><circle cx="17.8" cy="17.6" r="2.4" fill="#5B6BF0"/></g></svg>`
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {})
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } })
await page.setContent(`<style>body{margin:0}svg{display:block}</style>${svg}`)
await page.screenshot({ path: 'build/icon.png', omitBackground: true })
await browser.close()
