import { LoaderCircle, Mic, Square } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api, errorText } from '@/lib/api'
import { bytes, duration } from '@/lib/utils'
import { useApp } from '@/state/app'
import { Button, Dialog, IconButton } from './ui'

const RATE = 16_000
const LONGEST = 600

interface Recording { stop(): void; samples(): Float32Array }

async function record(onLevel: (level: number) => void): Promise<Recording> {
  if (!(await api('speech:arm'))) throw new Error('macOS has not allowed the microphone. Turn on NeuroDesk AI in System Settings, under Privacy & Security, Microphone.')
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
  const chunks: Float32Array[] = []
  const context = new AudioContext({ sampleRate: RATE })
  try {
    await context.audioWorklet.addModule('./recorder.js')
  } catch (error) {
    for (const track of stream.getTracks()) track.stop()
    throw error
  }
  const node = new AudioWorkletNode(context, 'recorder')
  node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
    chunks.push(data)
    if (chunks.length % 8 === 0) onLevel(Math.min(1, Math.sqrt(data.reduce((sum, x) => sum + x * x, 0) / data.length) * 8))
  }
  context.createMediaStreamSource(stream).connect(node).connect(context.destination)
  return {
    stop() {
      for (const track of stream.getTracks()) track.stop()
      void context.close()
    },
    samples() {
      const all = new Float32Array(chunks.reduce((n, c) => n + c.length, 0))
      let at = 0
      for (const c of chunks) {
        all.set(c, at)
        at += c.length
      }
      return all
    }
  }
}

/** Records only between two presses of this button, and turns the sound into text on this computer. */
export function Voice({ onText }: { onText: (text: string) => void }) {
  const [state, setState] = useState<'idle' | 'recording' | 'writing'>('idle')
  const [asking, setAsking] = useState(false)
  const [level, setLevel] = useState(0)
  const [seconds, setSeconds] = useState(0)
  const recording = useRef<Recording | null>(null)
  const { notify } = useApp.getState()

  useEffect(() => () => recording.current?.stop(), [])
  useEffect(() => {
    if (state !== 'recording') return
    const from = Date.now()
    const timer = setInterval(() => {
      const passed = Math.floor((Date.now() - from) / 1000)
      setSeconds(passed)
      if (passed >= LONGEST) void finish()
    }, 250)
    return () => clearInterval(timer)
  }, [state])

  const start = async (): Promise<void> => {
    try {
      if ((await api('speech:status')).state !== 'ready') {
        setAsking(true)
        return
      }
      setSeconds(0)
      recording.current = await record(setLevel)
      setState('recording')
    } catch (error) {
      notify('error', error instanceof DOMException && error.name === 'NotFoundError' ? 'No microphone was found.' : errorText(error))
    }
  }
  const finish = async (): Promise<void> => {
    const now = recording.current
    if (!now) return
    recording.current = null
    now.stop()
    setState('writing')
    try {
      const text = await api('speech:transcribe', now.samples())
      if (text) onText(text)
      else notify('info', 'No speech was heard in that recording.')
    } catch (error) {
      notify('error', errorText(error))
    }
    setState('idle')
  }
  return (
    <>
      {state === 'recording' && <span role="status" className="flex items-center gap-1.5 text-xs text-text-2 tabular-nums"><span className="size-2 rounded-full bg-danger" style={{ transform: `scale(${1 + level})` }} />{duration(seconds * 1000)}</span>}
      {state === 'recording'
        ? <IconButton label="Stop and write it down" side="top" className="text-danger" onClick={() => void finish()}><Square size={12} fill="currentColor" /></IconButton>
        : <IconButton label={state === 'writing' ? 'Writing down what you said' : 'Speak your message'} side="top" disabled={state === 'writing'} onClick={() => void start()}>{state === 'writing' ? <LoaderCircle size={15} className="animate-spin" /> : <Mic size={15} />}</IconButton>}
      <Dialog open={asking} onClose={() => setAsking(false)} title="Set up speaking" description="NeuroDesk turns speech into text on this computer, so no sound leaves it. That needs one download."><SpeechModel /></Dialog>
    </>
  )
}

/** Shows the state of the speech model, and downloads or removes it. */
export function SpeechModel() {
  const status = useApp((s) => s.speech)
  useEffect(() => { void api('speech:status').then((speech) => useApp.setState({ speech })) }, [])
  const run = (action: 'speech:install' | 'speech:remove'): void => void api(action).catch((e: unknown) => useApp.getState().notify('error', errorText(e)))
  if (!status) return null
  if (status.state === 'ready') return <div className="flex items-center gap-3"><p className="flex-1 text-text-2">The Whisper speech model is ready. It understands about 100 languages.</p><Button size="sm" onClick={() => run('speech:remove')}>Remove</Button></div>
  if (status.state === 'downloading') {
    const unpacking = status.received >= status.total
    return (
      <div className="flex items-center gap-3">
        <div className="flex-1"><p className="mb-1.5 text-text-2">{unpacking ? 'Checking and unpacking' : `Downloading, ${bytes(status.received)} of ${bytes(status.total)}`}</p><div role="progressbar" aria-label="Speech model download" aria-valuenow={Math.round((status.received / status.total) * 100)} className="h-1 overflow-hidden rounded-full bg-text/12"><div className="h-full bg-primary" style={{ width: `${(status.received / status.total) * 100}%` }} /></div></div>
        <Button size="sm" onClick={() => run('speech:remove')}>Cancel</Button>
      </div>
    )
  }
  return <div className="flex items-center gap-3"><p className="flex-1 text-text-2">OpenAI’s open Whisper model, {bytes(status.total)}, from GitHub.</p><Button variant="primary" onClick={() => run('speech:install')}>Download</Button></div>
}
