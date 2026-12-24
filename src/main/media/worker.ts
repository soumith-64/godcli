import { parentPort } from 'node:worker_threads'
import { readDocument } from './documents'
import { transcribe } from './speech'

export type Job = { type: 'document'; name: string; data: Uint8Array } | { type: 'speech'; dir: string; samples: Float32Array }

parentPort!.on('message', async ({ id, job }: { id: number; job: Job }) => {
  try {
    const value = job.type === 'document' ? await readDocument(job.name, job.data) : transcribe(job.dir, job.samples)
    parentPort!.postMessage({ id, value })
  } catch (error) {
    parentPort!.postMessage({ id, error: error instanceof Error ? error.message : String(error) })
  }
})
