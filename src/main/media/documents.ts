import { unzipSync } from 'fflate'
import type { ReadDocument } from '@shared/types'

const MAX_TEXT = 400_000
const MAX_UNPACKED = 60_000_000

const decode = (xml: string): string =>
  xml.replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&apos;', "'").replaceAll('&amp;', '&')

/** Unpacks only the parts that hold text, and refuses files that would grow without limit. */
function parts(data: Uint8Array, wanted: RegExp): Map<string, string> {
  let total = 0
  const files = unzipSync(data, {
    filter: (f) => {
      if (!wanted.test(f.name)) return false
      total += f.originalSize
      if (total > MAX_UNPACKED) throw new Error('This document is too large to read')
      return true
    }
  })
  return new Map(Object.entries(files).map(([name, bytes]) => [name, new TextDecoder().decode(bytes)]))
}
const numbered = (names: Iterable<string>): string[] => [...names].toSorted((a, b) => Number(/(\d+)\.xml$/.exec(a)?.[1] ?? 0) - Number(/(\d+)\.xml$/.exec(b)?.[1] ?? 0))
const runs = (xml: string, tag: string): string => [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => decode(m[1]!)).join('')

function word(data: Uint8Array): string {
  const xml = parts(data, /^word\/document\.xml$/).get('word/document.xml')
  if (!xml) throw new Error('This is not a Word document')
  return xml.split('</w:p>').map((p) => runs(p.replace(/<w:tab\/>/g, '<w:t>\t</w:t>').replace(/<w:br\s*\/>/g, '<w:t>\n</w:t>'), 'w:t')).join('\n')
}
function slides(data: Uint8Array): string {
  const files = parts(data, /^ppt\/slides\/slide\d+\.xml$/)
  if (files.size === 0) throw new Error('This is not a PowerPoint presentation')
  return numbered(files.keys()).map((name, i) => `Slide ${i + 1}\n${files.get(name)!.split('</a:p>').map((p) => runs(p, 'a:t')).filter(Boolean).join('\n')}`).join('\n\n')
}
function sheets(data: Uint8Array): string {
  const files = parts(data, /^xl\/(workbook|sharedStrings|worksheets\/sheet\d+)\.xml$/)
  const names = [...(files.get('xl/workbook.xml') ?? '').matchAll(/<sheet\s[^>]*?name="([^"]*)"/g)].map((m) => decode(m[1]!))
  const shared = (files.get('xl/sharedStrings.xml') ?? '').split('</si>').map((si) => runs(si, 't'))
  const pages = numbered([...files.keys()].filter((n) => n.includes('/worksheets/')))
  if (pages.length === 0) throw new Error('This is not an Excel workbook')
  return pages.map((page, i) => {
    const rows = [...files.get(page)!.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((row) => {
      const cells: string[] = []
      for (const [, attributes, body] of row[1]!.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const letters = /r="([A-Z]+)/.exec(attributes!)?.[1]
        const column = letters ? [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : cells.length
        while (cells.length < column) cells.push('')
        const value = /<v>([\s\S]*?)<\/v>/.exec(body ?? '')?.[1] ?? ''
        cells[column] = /t="s"/.test(attributes!) ? (shared[Number(value)] ?? '') : /t="inlineStr"/.test(attributes!) ? runs(body ?? '', 't') : decode(value)
      }
      return cells.join('\t')
    })
    return `Sheet ${names[i] ?? i + 1}\n${rows.join('\n')}`
  }).join('\n\n')
}

async function pdf(data: Uint8Array): Promise<ReadDocument> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = getDocument({ data, useSystemFonts: true, verbosity: 0 })
  const document = await task.promise.catch((error: Error) => { throw new Error(error.name === 'PasswordException' ? 'This PDF is protected with a password' : 'This PDF could not be read') })
  const pages: string[] = []
  let empty = 0
  try {
    for (let i = 1; i <= document.numPages; i++) {
      const page = await document.getPage(i)
      const { items } = await page.getTextContent()
      const text = items.map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : '')).join('').trim()
      if (!text) empty++
      pages.push(`Page ${i}\n${text}`)
      page.cleanup()
      if (pages.reduce((n, p) => n + p.length, 0) > MAX_TEXT) break
    }
  } finally {
    await task.destroy()
  }
  if (empty === pages.length) throw new Error('This PDF holds pictures of pages and no text. Attach the pages as images instead.')
  return { kind: 'text', text: pages.join('\n\n'), note: empty ? `${empty} of ${pages.length} pages had no text, so they may be scans or pictures` : null }
}

/** Reads a file the person attached. Works on the bytes alone, so nothing leaves the computer. */
export async function readDocument(name: string, data: Uint8Array): Promise<ReadDocument> {
  const type = name.split('.').at(-1)!.toLowerCase()
  if (type === 'heic' || type === 'heif') {
    const { default: convert } = await import('heic-convert')
    const jpeg = await convert({ buffer: data as unknown as ArrayBufferLike, format: 'JPEG', quality: 0.9 })
    return { kind: 'image', mime: 'image/jpeg', data: Buffer.from(jpeg).toString('base64') }
  }
  let result: ReadDocument
  if (type === 'pdf') result = await pdf(data)
  else if (type === 'docx') result = { kind: 'text', text: word(data), note: null }
  else if (type === 'pptx') result = { kind: 'text', text: slides(data), note: null }
  else if (type === 'xlsx') result = { kind: 'text', text: sheets(data), note: null }
  else if (data.subarray(0, 8000).includes(0)) throw new Error('This kind of file cannot be read. Images, PDF, Word, Excel, PowerPoint and text files can.')
  else result = { kind: 'text', text: new TextDecoder().decode(data), note: null }
  if (result.kind !== 'text') return result
  const text = result.text.replace(/\n{3,}/g, '\n\n').trim()
  if (!text) throw new Error('There is no text in this file')
  if (text.length <= MAX_TEXT) return { ...result, text }
  return { kind: 'text', text: text.slice(0, MAX_TEXT), note: `Only the first ${MAX_TEXT.toLocaleString('en-GB')} characters are included` }
}
