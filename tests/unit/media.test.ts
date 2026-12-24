import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { readDocument } from '../../src/main/media/documents'
import { pieces } from '../../src/main/media/speech'
import { Speech, textInImage, type MediaWorker } from '../../src/main/services/media'
import type { SpeechStatus } from '../../src/shared/types'

const fixture = (name: string): Buffer => readFileSync(join(import.meta.dirname, '../fixtures/documents', name))
const read = async (name: string): Promise<{ text: string; note: string | null }> => {
  const result = await readDocument(name, new Uint8Array(fixture(name)))
  if (result.kind !== 'text') throw new Error('Expected text')
  return result
}

describe('documents', () => {
  it('reads Word, Excel, PowerPoint and PDF files', async () => {
    const word = (await read('plan.docx')).text
    expect(word).toContain('Plan & scope\nFirst line\twith a tab')
    expect(word).toContain('A1\nB1')
    expect((await read('costs.xlsx')).text).toBe('Sheet Costs\nItem\tPrice\nTea\t3\n\t\t\tfar')
    expect((await read('talk.pptx')).text).toBe('Slide 1\nOpening\nHello there')
    const pdf = await read('note.pdf')
    expect(pdf.text).toContain('Hello from a PDF')
    expect(pdf.note).toContain('1 of 2 pages had no text')
  })
  it('says so when a file has nothing to read', async () => {
    await expect(read('scan.pdf')).rejects.toThrow('no text')
    await expect(readDocument('a.bin', new Uint8Array([1, 0, 2]))).rejects.toThrow('cannot be read')
    await expect(readDocument('fake.docx', zipSync({ 'other.xml': new Uint8Array(3) }))).rejects.toThrow('not a Word document')
  })
  it('copies the text out of a picture', async () => {
    expect(await textInImage(fixture('error.png'))).toBe('Error: file not found')
  }, 60_000)
})

describe('speech', () => {
  it('cuts long recordings at the quietest point', () => {
    const samples = new Float32Array(40 * 16_000).fill(0.5)
    samples.fill(0, 25 * 16_000, 26 * 16_000)
    const [first, second] = pieces(samples)
    expect(first!.length / 16_000).toBeGreaterThan(25)
    expect(first!.length / 16_000).toBeLessThan(26)
    expect(first!.length + second!.length).toBe(samples.length)
  })
  it('deletes a model that is not the expected file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nd-speech-'))
    const seen: SpeechStatus[] = []
    const speech = new Speech(join(dir, 'speech'), {} as MediaWorker, async () => new Response('not the model'), (s) => seen.push(s))
    await expect(speech.install()).rejects.toThrow('not the expected file')
    expect(existsSync(join(dir, 'speech'))).toBe(false)
    expect(seen.map((s) => s.state)).toEqual(['downloading', 'missing'])
    rmSync(dir, { recursive: true, force: true })
  })
})
