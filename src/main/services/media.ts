import { createHash } from 'node:crypto'
import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, rename, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { Worker } from 'node:worker_threads'
import type { ReadDocument, SpeechStatus } from '@shared/types'
import type { Job } from '../media/worker'
import { run } from './exec'

/** Runs slow work on files and sound in a separate thread, so the window never freezes. */
export class MediaWorker {
  private worker: Worker | null = null
  private readonly waiting = new Map<number, { resolve: (value: never) => void; reject: (error: Error) => void }>()
  private next = 0
  private idle: NodeJS.Timeout | null = null

  constructor(private readonly create: () => Worker) {}

  private run<T>(job: Job): Promise<T> {
    if (this.idle) clearTimeout(this.idle)
    if (!this.worker) {
      const worker = this.create()
      this.worker = worker
      worker.on('message', ({ id, value, error }: { id: number; value?: never; error?: string }) => {
        const job = this.waiting.get(id)
        this.waiting.delete(id)
        if (error === undefined) job?.resolve(value as never)
        else job?.reject(new Error(error))
        // The speech model takes a few hundred megabytes, so it is let go after a while.
        if (this.waiting.size === 0) this.idle = setTimeout(() => this.close(), 180_000).unref()
      })
      const failed = (error: Error): void => {
        if (this.worker === worker) this.worker = null
        for (const { reject } of this.waiting.values()) reject(error)
        this.waiting.clear()
      }
      worker.on('error', failed)
      worker.on('exit', () => failed(new Error('Reading stopped before it finished')))
    }
    const id = this.next++
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject })
      this.worker!.postMessage({ id, job })
    })
  }
  read(name: string, data: Uint8Array): Promise<ReadDocument> {
    return this.run({ type: 'document', name, data })
  }
  transcribe(dir: string, samples: Float32Array): Promise<string> {
    return this.run({ type: 'speech', dir, samples })
  }
  close(): void {
    const worker = this.worker
    this.worker = null
    void worker?.terminate()
  }
}

const MODEL = {
  url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-base.tar.bz2',
  bytes: 207_557_382,
  sha256: '911b2083efd7c0dca2ac3b358b75222660dc09fb716d64fbfc417ba6c99ff3de',
  folder: 'sherpa-onnx-whisper-base',
  files: ['base-encoder.int8.onnx', 'base-decoder.int8.onnx', 'base-tokens.txt']
}

/** Speech recognition on this computer. The model is only downloaded when the person asks for it. */
export class Speech {
  private download: { abort: AbortController; received: number } | null = null

  constructor(private readonly baseDir: string, private readonly media: MediaWorker, private readonly fetcher: typeof fetch, private readonly changed: (status: SpeechStatus) => void) {}

  private get dir(): string {
    return join(this.baseDir, MODEL.folder)
  }
  status(): SpeechStatus {
    const state = this.download ? 'downloading' : MODEL.files.every((f) => existsSync(join(this.dir, f))) ? 'ready' : 'missing'
    return { state, received: this.download?.received ?? 0, total: MODEL.bytes }
  }
  async install(): Promise<SpeechStatus> {
    if (this.status().state !== 'missing') return this.status()
    const abort = new AbortController()
    const download = { abort, received: 0 }
    this.download = download
    this.changed(this.status())
    const archive = join(this.baseDir, 'model.tar.bz2')
    const unpacked = join(this.baseDir, 'unpacked')
    try {
      await rm(this.baseDir, { recursive: true, force: true })
      await mkdir(unpacked, { recursive: true })
      const response = await this.fetcher(MODEL.url, { signal: abort.signal })
      if (!response.ok || !response.body) throw new Error(`The speech model could not be downloaded (status ${response.status})`)
      const hash = createHash('sha256')
      let shown = 0
      const count = new Transform({
        transform: (chunk: Buffer, _encoding, done) => {
          hash.update(chunk)
          download.received += chunk.length
          if (download.received - shown > 2_000_000) {
            shown = download.received
            this.changed(this.status())
          }
          done(null, chunk)
        }
      })
      await pipeline(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream), count, createWriteStream(archive), { signal: abort.signal })
      if (hash.digest('hex') !== MODEL.sha256) throw new Error('The downloaded speech model was not the expected file, so it was deleted')
      const tar = await run('tar', ['-xjf', archive, '-C', unpacked, ...MODEL.files.map((f) => `${MODEL.folder}/${f}`)], { timeout: 300_000 })
      if (tar.code !== 0) throw new Error(`The speech model could not be unpacked: ${tar.stderr.trim().slice(0, 300)}`)
      await rename(join(unpacked, MODEL.folder), this.dir)
    } catch (error) {
      await rm(this.baseDir, { recursive: true, force: true })
      if (!abort.signal.aborted) throw error
    } finally {
      this.download = null
      await rm(archive, { force: true })
      await rm(unpacked, { recursive: true, force: true })
      this.changed(this.status())
    }
    return this.status()
  }
  async remove(): Promise<SpeechStatus> {
    this.download?.abort.abort()
    this.media.close()
    await rm(this.baseDir, { recursive: true, force: true })
    this.changed(this.status())
    return this.status()
  }
  async transcribe(samples: Float32Array): Promise<string> {
    if (this.status().state !== 'ready') throw new Error('Download the speech model first')
    return this.media.transcribe(this.dir, samples)
  }
}

/** Copies the text out of a picture with a recogniser that is part of the app. English only. */
export async function textInImage(data: Buffer): Promise<string> {
  const { createWorker } = await import('tesseract.js')
  const language = dirname(createRequire(import.meta.url).resolve('@tesseract.js-data/eng/package.json'))
  const worker = await createWorker('eng', 1, { langPath: join(language, '4.0.0_best_int'), gzip: true, cacheMethod: 'none' })
  try {
    return (await worker.recognize(data)).data.text.trim()
  } finally {
    await worker.terminate()
  }
}
