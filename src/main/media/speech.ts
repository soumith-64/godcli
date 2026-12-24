import { createRequire } from 'node:module'
import { join } from 'node:path'

const RATE = 16_000
/** Whisper hears at most 30 seconds at a time. */
const MAX_PIECE = 28 * RATE

interface Recogniser {
  createStream(): { acceptWaveform(rate: number, samples: Float32Array): void; free(): void }
  decode(stream: unknown): void
  getResult(stream: unknown): { text: string }
}
let recogniser: { dir: string; engine: Recogniser } | null = null

/** Cuts long recordings where the speaker pauses, so no word is split. */
export function pieces(samples: Float32Array): Float32Array[] {
  const found: Float32Array[] = []
  let from = 0
  while (samples.length - from > MAX_PIECE) {
    const window = RATE / 5
    let quietest = from + MAX_PIECE
    let least = Infinity
    for (let at = from + MAX_PIECE - 6 * RATE; at + window <= from + MAX_PIECE; at += window / 2) {
      let energy = 0
      for (let i = at; i < at + window; i++) energy += samples[i]! ** 2
      if (energy < least) {
        least = energy
        quietest = at + window / 2
      }
    }
    found.push(samples.subarray(from, quietest))
    from = quietest
  }
  found.push(samples.subarray(from))
  return found
}

export function transcribe(dir: string, samples: Float32Array): string {
  if (recogniser?.dir !== dir) {
    const { createOfflineRecognizer } = createRequire(import.meta.url)('sherpa-onnx') as { createOfflineRecognizer(config: object): Recogniser }
    recogniser = {
      dir,
      engine: createOfflineRecognizer({
        modelConfig: {
          whisper: { encoder: join(dir, 'base-encoder.int8.onnx'), decoder: join(dir, 'base-decoder.int8.onnx'), language: '', task: 'transcribe', tailPaddings: -1 },
          tokens: join(dir, 'base-tokens.txt'), numThreads: 1, provider: 'cpu', debug: 0
        }
      })
    }
  }
  const { engine } = recogniser
  return pieces(samples).filter((p) => p.length > RATE / 10).map((piece) => {
    const stream = engine.createStream()
    try {
      stream.acceptWaveform(RATE, piece)
      engine.decode(stream)
      return engine.getResult(stream).text.trim()
    } finally {
      stream.free()
    }
  }).filter((t) => t && !/^[[(].*[\])]$/.test(t)).join(' ')
}
