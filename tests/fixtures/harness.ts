import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AgentManager } from '../../src/main/agents/manager'
import { Database } from '../../src/main/db/database'
import { Store } from '../../src/main/db/store'
import { Checkpoints } from '../../src/main/services/checkpoints'
import { Credentials, type Encryption } from '../../src/main/services/credentials'
import { Workspaces } from '../../src/main/services/workspaces'
import { ProjectMemory } from '../../src/main/services/project-memory'
import { log } from '../../src/main/services/logger'
import type { ApprovalDecision, ApprovalRequest, Conversation, PermissionProfile, PushEvent } from '../../src/shared/types'

/** Reversible stand-in for OS encryption; only the tests use it. */
export const fakeCrypto: Encryption = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from([...Buffer.from(s)].map((b) => b ^ 0x5a)),
  decryptString: (b) => Buffer.from([...b].map((x) => x ^ 0x5a)).toString(),
  decryptStringAsync: async (b) => ({ result: fakeCrypto.decryptString(b) })
}

export function harness(options: { onApproval?: (r: ApprovalRequest) => ApprovalDecision } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'linkit-'))
  const project = join(dir, 'project')
  const home = join(dir, 'home')
  mkdirSync(project)
  mkdirSync(home)
  writeFileSync(join(project, 'README.md'), '# Sample\n')

  // Give the provider programs an empty home, so no real login or setting is used.
  const saved = { ...process.env }
  for (const key of Object.keys(process.env)) if (/^(CLAUDE|ANTHROPIC|OPENAI|XAI|OLLAMA|CODEX|GEMINI|META|GOOGLE|COPILOT|GITHUB|GH|GROQ|OPENROUTER)/.test(key)) delete process.env[key]
  Object.assign(process.env, { HOME: home, CODEX_HOME: join(home, '.codex'), CLAUDE_CONFIG_DIR: join(home, '.claude'), NO_PROXY: '127.0.0.1', DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' })

  const store = new Store(new Database(join(dir, 'test.db')))
  const memory = new ProjectMemory(store, join(dir, 'private-memory'))
  const events: { event: PushEvent; payload: unknown }[] = []
  const approvals: ApprovalRequest[] = []
  const start = (): AgentManager => new AgentManager(store, memory, new Checkpoints(join(dir, 'checkpoints')), new Credentials(join(dir, 'credentials.json'), fakeCrypto), new Workspaces(join(dir, 'workspaces')), join(dir, 'attachments'), '0.0.0-test', (event, payload) => {
    events.push({ event, payload })
    if (event !== 'approval:request') return
    const request = payload as ApprovalRequest
    approvals.push(request)
    setTimeout(() => manager.resolveApproval(request.id, options.onApproval?.(request) ?? 'once'), 5)
  })
  const manager = start()
  const projectId = store.upsertProject('project', project)
  return {
    dir, project, home, store, memory, manager, events, approvals, projectId, logs: () => log.list().map((l) => `${l.scope}: ${l.message}`),
    /** A second manager on the same data, as after closing and opening the app. */
    restart: start,
    conversation: (agentId: string, permission: PermissionProfile): Conversation => store.createConversation(projectId, agentId, permission),
    cleanup() {
      manager.closeAll()
      store.db.close()
      for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key]
      Object.assign(process.env, saved)
      // A program that is still ending can write once more. Node's own retries do not cover a folder that fills up again.
      for (let tries = 0; ; tries++) {
        try {
          rmSync(dir, { recursive: true, force: true })
          break
        } catch (error) {
          if (tries === 30) throw error
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)
        }
      }
    }
  }
}
export type Harness = ReturnType<typeof harness>
