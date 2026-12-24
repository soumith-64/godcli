import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Orchestra } from '../../src/main/agents/orchestra'
import type { OrchestraRun } from '../../src/shared/types'
import { directServer, type DirectStep } from '../fixtures/direct-server'
import { harness, type Harness } from '../fixtures/harness'
import type { ModelServer } from '../fixtures/model-servers'

let h: Harness
let server: ModelServer
let orchestra: Orchestra
const setup = async (steps: DirectStep[], keys: string[] = ['gemini-api']): Promise<void> => {
  h = harness()
  server = await directServer(steps)
  h.manager.loadAdapters()
  for (const id of keys) await h.manager.setApiKey(id, 'test-key-123')
  await h.manager.connect('ollama')
  // The free limit for one minute would make a team of five wait.
  h.store.setSettings({ freeLimit: { ...h.store.settings().freeLimit, on: false } })
  orchestra = new Orchestra(h.store, h.manager, (event, payload) => h.events.push({ event, payload }))
}
afterEach(async () => {
  h.cleanup()
  await server.close()
})
const finished = async (id: string): Promise<OrchestraRun> => {
  const now = (): OrchestraRun => orchestra.runs(h.projectId).find((r) => r.id === id)!
  await expect.poll(() => now().status, { timeout: 15_000 }).not.toBe('running')
  return now()
}
const asked = (at: number): string => JSON.stringify(server.requests[at])

describe('a team', () => {
  it('plans, shares the work out, reviews it and fixes what the review found, in one conversation', async () => {
    await setup([
      { tool: 'write_file', input: { path: 'early.txt', content: 'x' } }, { text: 'Here is the plan:\n1. **Builder**: Write the page. It goes in index.html.\n2. Nobody: Something else\n3. Builder: Write the notes' },
      { tool: 'write_file', input: { path: 'index.html', content: '<h1>Hi</h1>\n' } }, { text: 'The page is in index.html.' }, { text: 'Notes written.' },
      { text: 'FIX\n- The title is missing.' }, { text: 'Added the title.' }
    ])
    const { id } = orchestra.start(h.projectId, 'build-and-check', 'Make a small page', 'automatic')
    const run = await finished(id)
    expect(run).toMatchObject({ status: 'done', note: null })
    expect(run.steps.map((s) => [s.kind, s.title, s.status])).toEqual([
      ['plan', 'Plan the work', 'done'], ['work', 'Write the page', 'done'], ['work', 'Write the notes', 'done'], ['review', 'Review the result', 'done'], ['fix', 'Fix what the review found', 'done']
    ])
    // With two agents ready, the one that reviews is not the one that built it.
    expect(run.cast.map((c) => c.agentId)).toEqual(['gemini-api', 'gemini-api', 'ollama'])
    expect(run.steps[3]!.agentId).toBe('ollama')
    expect(existsSync(join(h.project, 'index.html'))).toBe(true)
    expect(asked(2)).toContain('Follow the style that is already in the project')
    expect(asked(0)).not.toContain('Follow the style that is already in the project')
    expect(asked(5)).toMatch(/index\.html \(added.*Notes written/)
    // Planning cannot change anything.
    expect(existsSync(join(h.project, 'early.txt'))).toBe(false)
    expect(h.store.conversationEvents(run.conversationId).some((e) => e.kind === 'memory' && e.title.includes('Write the page'))).toBe(true)
  })
  it('gives the whole task to one member when the plan cannot be read, and keeps a good review short', async () => {
    await setup([{ text: 'I would simply do it.' }, { text: 'Did it.' }, { text: 'OK, this does what was asked. Nothing to FIX.' }])
    const run = await finished(orchestra.start(h.projectId, 'build-and-check', 'Rename the title', 'automatic').id)
    expect(run.steps.map((s) => s.kind)).toEqual(['plan', 'work', 'review'])
    expect(run.status).toBe('done')
    expect(server.requests).toHaveLength(3)
  })
  it('uses the person\'s own team and rules, stops when asked and carries on later', async () => {
    await setup([{ silent: true }, { text: 'Finished.' }])
    h.store.setSettings({
      ruleSets: [{ id: 'mine', name: 'Mine', text: 'Always write in rhyme.' }],
      teams: [{ id: 'solo', name: 'Solo', description: '', rules: ['mine'], members: [{ id: 'w', name: 'Poet', part: 'worker', agentId: 'ollama', model: 'worker:8b', instructions: 'Write.', rules: [] }] }]
    })
    const { id } = orchestra.start(h.projectId, 'solo', 'Write a poem', 'automatic')
    expect(() => orchestra.start(h.projectId, 'solo', 'Another', 'automatic')).toThrow('already at work')
    await expect.poll(() => server.requests.length).toBe(1)
    await orchestra.stop(id)
    expect((await finished(id)).status).toBe('stopped')
    orchestra.resume(id, h.projectId)
    expect((await finished(id)).status).toBe('done')
    expect(asked(1)).toContain('Always write in rhyme.')
    expect(asked(1)).toContain('worker:8b')
  })
  it('says which agent is missing instead of starting', async () => {
    await setup([], [])
    h.store.setSettings({ teams: [{ id: 'solo', name: 'Solo', description: '', rules: [], members: [{ id: 'w', name: 'Coder', part: 'worker', agentId: 'claude', model: null, instructions: 'Code.', rules: [] }] }] })
    expect(() => orchestra.start(h.projectId, 'solo', 'Do it', 'automatic')).toThrow('The agent chosen for Coder is not connected')
  })
})

describe('trouble on the way', () => {
  const problems = (id: string) => h.store.conversationEvents(id).filter((e) => e.kind === 'error')
  it('mends a passing fault with one short second try', async () => {
    await setup([{ status: 400, body: { error: { code: 400, message: 'INTERNAL {"reason":"x"}' } } }, { text: 'Here you are.' }])
    const c = h.conversation('gemini-api', 'manual')
    expect(await h.manager.send(c.id, 'Explain the parser in detail', [])).toMatchObject({ status: 'complete', answer: 'Here you are.' })
    expect(problems(c.id)).toEqual([])
    expect(server.requests).toHaveLength(2)
  })
  it('turns to another connected agent when the fault stays, and says so plainly', async () => {
    const fault = { status: 400, body: { error: { code: 400, message: 'INTERNAL {"reason":"x"}' } } }
    await setup([fault, fault, { text: 'Carried on.' }])
    const c = h.conversation('gemini-api', 'manual')
    expect(await h.manager.send(c.id, 'Explain the parser in detail', [])).toMatchObject({ status: 'complete' })
    expect(h.store.conversation(c.id).agentId).toBe('ollama')
    expect(problems(c.id)[0]!.detail).toMatchObject({ handedTo: 'Ollama', problem: 'unknown' })
    expect(problems(c.id)[0]!.detail.text).not.toMatch(/[{}]/)
    expect(h.events.some((e) => e.event === 'notice' && /Ollama is carrying on\. It runs on this computer/.test((e.payload as { text: string }).text))).toBe(true)
  })
  it('replaces an agent that sends nothing, unless that is turned off', async () => {
    await setup([{ silent: true }, { text: 'Quicker.' }, { silent: true }])
    h.store.setSettings({ slowAfter: 0.3 })
    const c = h.conversation('gemini-api', 'manual')
    expect(await h.manager.send(c.id, 'Explain the parser in detail', [])).toMatchObject({ status: 'complete', answer: 'Quicker.' })
    expect(problems(c.id)[0]!.title).toBe('Gemini took too long')

    h.store.setSettings({ limitFallback: null })
    const d = h.conversation('gemini-api', 'manual')
    const waiting = h.manager.send(d.id, 'Explain the parser in detail', [])
    await expect.poll(() => h.events.some((e) => e.event === 'turn:waiting' && /^Nothing from Gemini/.test((e.payload as { text: string }).text))).toBe(true)
    await h.manager.interrupt(d.id)
    expect((await waiting).status).toBe('cancelled')
    expect(h.store.conversation(d.id).agentId).toBe('gemini-api')
  })
  it('never passes a wrong key on to another agent', async () => {
    await setup([])
    await h.manager.setApiKey('gemini-api', 'wrong-key')
    const c = h.conversation('gemini-api', 'manual')
    expect((await h.manager.send(c.id, 'Explain the parser in detail', [])).status).toBe('error')
    expect(h.store.conversation(c.id).agentId).toBe('gemini-api')
    expect(server.requests).toHaveLength(0)
  })
})
