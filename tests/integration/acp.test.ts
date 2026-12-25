import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { which } from '../../src/main/services/exec'
import { harness, type Harness } from '../fixtures/harness'

const ID = 'custom:fixture'

describe('Agent Client Protocol', () => {
  let h: Harness
  const setup = (options: Parameters<typeof harness>[0] = {}): void => {
    h = harness(options)
    h.store.setSettings({ customAgents: [{ id: ID, name: 'Fixture', command: process.execPath, args: [resolve('tests/fixtures/acp-agent.mjs')], palette: null }] })
    h.manager.loadAdapters()
  }
  afterEach(() => h.cleanup())

  it('connects and lists models', async () => {
    setup()
    const info = (await h.manager.connect(ID)).find((a) => a.id === ID)!
    expect(info).toMatchObject({ connected: true, auth: 'signed-in', error: null })
    expect(info.models.map((m) => m.id)).toEqual(['small', 'large'])
  })
  it('says when the agent is signed out', async () => {
    setup()
    process.env.ACP_TEST_SIGNED_OUT = '1'
    expect((await h.manager.connect(ID)).find((a) => a.id === ID)).toMatchObject({ connected: false, auth: 'signed-out' })
  })
  it('explains a saved command that only installs a program, and never runs it', async () => {
    h = harness()
    h.store.setSettings({ customAgents: [{ id: ID, name: 'Fixture', command: 'curl', args: ['-fsSL', 'https://localhost:1/install.sh', '|', 'bash'], palette: null }] })
    h.manager.loadAdapters()
    const info = (await h.manager.connect(ID)).find((a) => a.id === ID)!
    expect(info.connected).toBe(false)
    expect(info.error).toContain('run that line in the terminal')
  })
  it('asks once for a write it then performs, and records it', async () => {
    setup()
    const c = h.conversation(ID, 'manual')
    await h.manager.send(c.id, 'WRITE', [])
    expect(h.approvals).toHaveLength(1)
    expect(readFileSync(join(h.project, 'acp.txt'), 'utf8')).toBe('from acp\n')
    expect(h.store.changes(c.id)).toMatchObject([{ path: 'acp.txt', kind: 'added' }])
    expect(h.store.messages(c.id).at(-1)!.content).toBe('Wrote the file.')
  })
  it('blocks writes in read-only conversations and rejects ones outside the project', async () => {
    setup({ onApproval: () => 'reject' })
    const ro = h.conversation(ID, 'read-only')
    await h.manager.send(ro.id, 'WRITE', [])
    expect(existsSync(join(h.project, 'acp.txt'))).toBe(false)
    expect(h.approvals).toHaveLength(0)
    const auto = h.conversation(ID, 'automatic')
    await h.manager.send(auto.id, 'ESCAPE', [])
    expect(h.approvals).toMatchObject([{ risk: 'high' }])
    expect(h.store.messages(auto.id).at(-1)!.content).toBe('refused')
  })
  it('does not repeat replayed messages after resuming', async () => {
    setup()
    const c = h.conversation(ID, 'manual')
    await h.manager.send(c.id, 'one', [])
    h.manager.closeAll()
    await h.manager.send(c.id, 'two', [])
    expect(h.store.messages(c.id).at(-1)!.content).toBe('Got: two')
  })
  it('cancels a running prompt', async () => {
    setup()
    const c = h.conversation(ID, 'manual')
    const turn = h.manager.send(c.id, 'WAIT', [])
    await new Promise((r) => setTimeout(r, 1000))
    await h.manager.interrupt(c.id)
    await turn
    expect(h.store.messages(c.id).at(-1)!.status).toBe('cancelled')
  })
  it('hands nothing over in a conversation that has not started', () => {
    setup()
    const c = h.conversation(ID, 'manual')
    h.manager.switchAgent(c.id, 'codex', 'NOTE')
    expect(h.store.messages(c.id)).toEqual([])
    expect(h.store.conversation(c.id).agentId).toBe('codex')
  })
  it('hands a conversation to another agent with its history', async () => {
    setup()
    const c = h.conversation(ID, 'manual')
    await h.manager.send(c.id, 'WRITE the parser', [])
    const { text } = h.manager.handover(c.id)
    expect(text).toContain('WRITE the parser')
    expect(text).toContain('acp.txt (added')
    h.manager.switchAgent(c.id, ID, 'HANDOVER NOTE')
    await h.manager.send(c.id, 'continue', [])
    expect(h.store.messages(c.id).map((m) => m.role)).toEqual(['user', 'assistant', 'handover', 'user', 'assistant'])
    expect(h.store.messages(c.id).at(-1)!.content).toContain('HANDOVER NOTE')
    await h.manager.send(c.id, 'again', [])
    expect(h.store.messages(c.id).at(-1)!.content).toBe('Got: again')
  })
  it.skipIf(!which('copilot'))('completes a real handshake with the installed Copilot CLI', async () => {
    setup()
    const info = (await h.manager.connect('copilot')).find((a) => a.id === 'copilot')!
    expect(info.error).toBeNull()
    expect(info.auth).toBe('signed-out')
  }, 60_000)
  it.skipIf(!which('gemini'))('completes a real handshake with the installed Gemini CLI', async () => {
    setup()
    const info = (await h.manager.connect('gemini')).find((a) => a.id === 'gemini')!
    expect(info.error).toBeNull()
    expect(info.auth).toBe('signed-out')
  }, 60_000)
})
