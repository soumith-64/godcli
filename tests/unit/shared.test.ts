import { describe, expect, it } from 'vitest'
import { readNvidia, readWindows } from '../../src/main/services/hardware'
import { isInstallLine, splitCommand } from '../../src/shared/commands'
import { bestLocalModel, fits, LOCAL_MODELS, type Hardware } from '../../src/shared/local-models'
import { cast, readPlan, RULE_SETS, TEAMS, wantsFix, withOwn } from '../../src/shared/orchestra'
import { plainText, problem } from '../../src/shared/problems'
import type { AgentInfo } from '../../src/shared/types'

describe('problems in plain words', () => {
  it('says what happened and what to do, without codes', () => {
    const cases: [string, string, RegExp][] = [
      ['401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}', 'key', /Check it on the Agents page/],
      ['TypeError: fetch failed', 'connection', /internet connection/],
      ['request to https://x failed, reason: connect ECONNREFUSED 1.2.3.4:443', 'connection', /internet connection/],
      ['{"error":{"code":429,"message":"rate_limit_error"}}', 'limit', /usage limit/],
      ['Claude Code process exited with code 1', 'unknown', /ran into a problem/],
      ['Your credit balance is too low to access the API.', 'account', /credit balance is too low/],
      ['prompt is too long: 201234 tokens > 200000 maximum', 'long', /Start a new one/]
    ]
    for (const [raw, kind, text] of cases) {
      const found = problem(raw, 'Claude')
      expect(found.kind, raw).toBe(kind)
      expect(found.text, raw).toMatch(text)
      expect(found.text, raw).not.toMatch(/[{}]|E[A-Z]{4,}|\b\d{3}\b/)
    }
  })
  it('keeps a sentence that is already plain', () => {
    expect(problem('The project folder is missing')).toEqual({ kind: 'told', text: 'The project folder is missing' })
    expect(plainText('SqliteError: SQLITE_BUSY at foo (/a/b.js:1:2)')).toBe('That did not work. Please try again.')
  })
})

describe('the command of an added agent', () => {
  it('tells a line that installs a program from one that starts an agent', () => {
    for (const line of ['curl -fsSL https://dev.meta.ai/install.sh | bash', 'irm https://x.dev/install.ps1 | iex', 'npm install -g opencode-ai', 'brew install opencode', 'cd app && agent acp']) expect(isInstallLine(splitCommand(line)), line).toBe(true)
    for (const line of ['muse acp', 'opencode acp', 'npx -y some-agent --acp', '"/Applications/My Agent/agent" acp', 'agent --url "https://x.dev/?a=1&b=2"', '']) expect(isInstallLine(splitCommand(line)), line).toBe(false)
  })
})

describe('teams', () => {
  const { members } = TEAMS.find((t) => t.id === 'full-team')!
  it('reads a plan in the shapes models write, and nothing else', () => {
    expect(readPlan('Plan:\n1. Designer: Lay out the page. Use index.html.\n   Keep it small.\n2) [Coder] - Add the logic\n3. Boss: Rule\n- Coder: no number\n4. **Tester**: Run the tests.', members)).toEqual([
      { memberId: 'designer', title: 'Lay out the page', instructions: 'Lay out the page. Use index.html.\nKeep it small.' },
      { memberId: 'coder', title: 'Add the logic', instructions: 'Add the logic' }, { memberId: 'tester', title: 'Run the tests', instructions: 'Run the tests.' }
    ])
    expect(wantsFix('**FIX**\n- one')).toBe(true)
    expect(wantsFix('OK. Nothing to FIX here.')).toBe(false)
  })
  it('refers only to rules that exist, and lets the person replace a ready-made one', () => {
    for (const t of TEAMS) for (const id of [...t.rules, ...t.members.flatMap((m) => m.rules)]) expect(RULE_SETS.some((r) => r.id === id), id).toBe(true)
    expect(withOwn([{ id: 'a', v: 1 }, { id: 'b', v: 1 }], [{ id: 'c', v: 2 }, { id: 'a', v: 2 }])).toEqual([{ id: 'a', v: 2 }, { id: 'b', v: 1 }, { id: 'c', v: 2 }])
  })
  it('shares out only agents that are ready', () => {
    const agent = (id: string, connected: boolean, auth = 'signed-in'): AgentInfo => ({ id, connected, auth, installed: true, setup: 'program' }) as AgentInfo
    const team = TEAMS[0]!
    expect(cast(team, [agent('ollama', true), agent('codex', true), agent('claude', false, 'signed-out')]).map((a) => a?.id)).toEqual(['codex', 'codex', 'ollama'])
    expect(cast(team, [])).toEqual([null, null, null])
  })
})

describe('models for this computer', () => {
  const pc = (memory: number, graphics: Hardware['graphics'] = null, shared = false): Hardware => ({ memory, chip: '', graphics, shared })
  it('suggests what the memory and graphics can carry', () => {
    expect(bestLocalModel(pc(16, null, true))?.id).toBe('ornith:9b')
    expect(bestLocalModel(pc(15))?.id).toBe('ornith:9b')
    expect(bestLocalModel(pc(8))?.id).toBe('qwen3:4b')
    expect(bestLocalModel(pc(4))).toBeNull()
    expect(bestLocalModel(pc(16, { name: 'RTX 4090', memory: 24 }))?.id).toBe('muse-glimmer-1.5:30b')
    // Plenty of memory, but no graphics card: a large model would take minutes for each answer.
    expect(bestLocalModel(pc(64))?.id).toBe('ornith:9b')
    expect(fits({ size: 19, memory: 32 }, pc(64))).toBe('slow')
    expect(fits({ size: 65, memory: 96 }, pc(32, null, true))).toBe('no')
  })
  it('calls no other company\'s model Claude or ChatGPT', () => {
    for (const m of LOCAL_MODELS) expect(m.name).not.toMatch(/claude|chatgpt/i)
  })
  it('reads what the graphics drivers report', () => {
    expect(readNvidia('NVIDIA GeForce RTX 4070, 12282\n\n')).toEqual([{ name: 'NVIDIA GeForce RTX 4070', memory: 12 }])
    expect(readNvidia('NVIDIA-SMI has failed')).toEqual([])
    expect(readWindows('AMD Radeon RX 7800 XT|17163091968\r\nIntel UHD|\r\n')).toEqual([{ name: 'AMD Radeon RX 7800 XT', memory: 16 }])
  })
})
