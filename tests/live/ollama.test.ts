import { afterAll, expect, it } from 'vitest'
import { harness } from '../fixtures/harness'

/** Installs the real Ollama and downloads a small real model, so it only runs where it is asked for: LIVE_OLLAMA=1. */
const h = harness()
afterAll(() => h.cleanup())

it.skipIf(!process.env.LIVE_OLLAMA)('installs Ollama, downloads a model, connects it and gets an answer', { timeout: 15 * 60_000 }, async () => {
  const model = 'qwen3:0.6b'
  const before = await h.manager.localState()
  console.log('This computer:', JSON.stringify(before))
  expect(before.installed).toBe(false)
  h.manager.local.pull(model)
  await expect.poll(() => h.manager.local.list().map((p) => p.error ?? 'going'), { timeout: 12 * 60_000, interval: 1000 }).toEqual([])
  await expect.poll(() => h.manager.list().find((a) => a.id === 'ollama')!.connected, { timeout: 60_000 }).toBe(true)
  expect(h.store.settings().defaultAgent).toBe('ollama')
  const c = h.conversation('ollama', 'read-only')
  h.store.updateConversation(c.id, { model })
  const result = await h.manager.send(c.id, 'Say hello in one short sentence.', [])
  console.log('It answered:', result.answer.slice(0, 200))
  expect(result).toMatchObject({ status: 'complete' })
  expect(result.answer).not.toBe('')
})
