import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, relative } from 'node:path'
import { z } from 'zod'
import { MEMORY_FOLDER, type ActivityDetail, type ActivityKind, type PlanStep } from '@shared/types'
import { spawnShell } from '../../services/exec'
import { indexFiles, listDir, resolveInside, searchFiles } from '../../services/files'
import type { ProposedAction } from '../../services/policy'
import { isSensitivePath } from '../../services/redact'
import type { SessionHost } from '../types'
import type { McpTools } from './mcp'

/** The tools Linkit gives to a model it calls directly, because no coding agent sits in between. */
const MAX_RESULT = 40_000
/** Shared memory grows without end, so a model gets the start of a file and is told to search instead of reading it all. */
const MEMORY_LINES = 80
const path = z.string().min(1).describe('Path relative to the project folder')

const SCHEMAS = {
  list_files: { description: 'List the files and folders in one folder of the project.', input: z.object({ path: z.string().describe('Folder relative to the project, or an empty string for the project folder') }) },
  find_files: { description: 'Find files in the project whose path contains the given text. Dependency and build folders are skipped.', input: z.object({ query: z.string().min(1) }) },
  search_text: { description: 'Search the text of the project files, ignoring case. Returns path, line number and line. Plain text only, not a regular expression.', input: z.object({ query: z.string().min(2), folder: z.string().optional().describe('Only look in this folder, relative to the project. Needed for folders that are normally skipped, such as .linkit/history') }) },
  read_file: { description: 'Read a text file. Lines are numbered from 1. Use offset and limit for long files.', input: z.object({ path, offset: z.number().int().min(1).optional(), limit: z.number().int().min(1).max(5000).optional() }) },
  write_file: { description: 'Create a file, or replace all of its content. For a small change to an existing file use edit_file.', input: z.object({ path, content: z.string() }) },
  edit_file: { description: 'Replace one exact piece of text in a file. old_text must appear exactly once, so include enough lines around it. Do not include line numbers.', input: z.object({ path, old_text: z.string().min(1), new_text: z.string() }) },
  run_command: { description: 'Run a shell command in the project folder and return its output. Commands that wait for input or never end are stopped after the time limit, so set background to true for a web server or a watcher: it keeps running, and you get its first output. Calling it again with the same command returns the latest output.', input: z.object({ command: z.string().min(1), background: z.boolean().optional(), timeout_seconds: z.number().int().min(1).max(1800).optional() }) },
  update_plan: { description: 'Show the user your plan for work with several steps. Send every step each time, and update it as steps start and finish.', input: z.object({ steps: z.array(z.object({ text: z.string().min(1), status: z.enum(['pending', 'running', 'done']) })).min(1).max(40) }) }
}
export type ToolName = keyof typeof SCHEMAS

export interface ToolSpec {
  name: string
  description: string
  schema: { type: 'object'; [key: string]: unknown }
}
export const TOOLS: ToolSpec[] = Object.entries(SCHEMAS).map(([name, { description, input }]) => {
  const { $schema: _, ...schema } = z.toJSONSchema(input)
  return { name, description, schema: schema as ToolSpec['schema'] }
})

export interface ToolCall {
  id: string
  name: string
  /** The arguments exactly as the model wrote them, or already parsed. */
  input: unknown
}
export interface ToolResult {
  id: string
  name: string
  text: string
  ok: boolean
}

const clip = (text: string): string => (text.length > MAX_RESULT ? `${text.slice(0, MAX_RESULT)}\n[Cut here. ${text.length - MAX_RESULT} more characters.]` : text)
const lines = (text: string, sign: string): string => text.split('\n').map((l) => `${sign} ${l}`).join('\n')

interface Prepared {
  kind: ActivityKind
  title: string
  detail: ActivityDetail
  action: ProposedAction | null
  preview: string
  run(signal: AbortSignal, output: (text: string) => void): Promise<string>
}

function prepare(root: string, name: ToolName, raw: unknown, host: SessionHost): Prepared {
  const at = (p: string): { file: string; paths: string[] } => {
    const file = resolveInside(root, p)
    return { file, paths: [file] }
  }
  switch (name) {
    case 'list_files': {
      const input = SCHEMAS.list_files.input.parse(raw)
      const dir = input.path.replace(/^\.?\/+|\/+$/g, '').replace(/^\.$/, '')
      const { paths } = at(dir || '.')
      return {
        kind: 'search', title: `List ${dir || 'the project folder'}`, detail: { files: paths }, action: { kind: 'read', paths }, preview: '',
        run: async () => (await listDir(root, dir)).map((e) => `${e.path}${e.isDir ? '/' : ''}`).join('\n') || 'The folder is empty.'
      }
    }
    case 'find_files': {
      const { query } = SCHEMAS.find_files.input.parse(raw)
      return {
        kind: 'search', title: `Find files named ${query}`, detail: { text: query }, action: { kind: 'read' }, preview: '',
        run: async () => (await indexFiles(root)).filter((f) => f.toLowerCase().includes(query.toLowerCase())).slice(0, 300).join('\n') || 'No file matches.'
      }
    }
    case 'search_text': {
      const input = SCHEMAS.search_text.input.parse(raw)
      const { query } = input
      const folder = relative(root, at(input.folder || '.').file).replaceAll('\\', '/')
      return {
        kind: 'search', title: `Search for ${query}`, detail: { text: query }, action: { kind: 'read', ...(folder ? { paths: at(folder).paths } : {}) }, preview: '',
        // Reading a credentials file needs the person's approval, so its lines must not leak through a search.
        run: async () => (await searchFiles(root, query, 300, folder)).filter((h) => !isSensitivePath(h.path)).map((h) => `${h.path}:${h.line}: ${h.preview}`).join('\n') || 'Nothing matches.'
      }
    }
    case 'read_file': {
      const input = SCHEMAS.read_file.input.parse(raw)
      const { file, paths } = at(input.path)
      return {
        kind: 'read', title: 'Read file', detail: { files: paths }, action: { kind: 'read', paths }, preview: input.path,
        run: async () => {
          const text = await readText(file, input.path)
          const from = (input.offset ?? 1) - 1
          const all = text.split('\n')
          const memory = relative(root, file).replaceAll('\\', '/').startsWith(`${MEMORY_FOLDER}/`)
          const part = all.slice(from, from + (input.limit ?? (memory ? MEMORY_LINES : 2000)))
          const rest = all.length - from - part.length
          return `${part.map((l, i) => `${from + i + 1}\t${l}`).join('\n')}${rest > 0 ? `\n[${rest} more lines${memory ? `. Use search_text with the folder ${MEMORY_FOLDER} to find what you need` : ''}]` : ''}`
        }
      }
    }
    case 'write_file': {
      const input = SCHEMAS.write_file.input.parse(raw)
      const { file, paths } = at(input.path)
      return {
        kind: 'edit', title: 'Write file', detail: { files: paths, change: { text: input.content, whole: true } }, action: { kind: 'edit', paths }, preview: input.content.slice(0, 20_000),
        run: async () => {
          await mkdir(dirname(file), { recursive: true })
          await writeFile(file, input.content)
          return `Wrote ${input.path}.`
        }
      }
    }
    case 'edit_file': {
      const input = SCHEMAS.edit_file.input.parse(raw)
      const { file, paths } = at(input.path)
      return {
        kind: 'edit', title: 'Edit file', detail: { files: paths, change: { text: `${lines(input.old_text, '-')}\n${lines(input.new_text, '+')}`, whole: false } }, action: { kind: 'edit', paths }, preview: `${lines(input.old_text, '-')}\n${lines(input.new_text, '+')}`.slice(0, 20_000),
        run: async () => {
          const text = await readText(file, input.path)
          const parts = text.split(input.old_text)
          if (parts.length === 1) throw new Error('old_text was not found in the file. Read the file again and copy the text exactly.')
          if (parts.length > 2) throw new Error(`old_text appears ${parts.length - 1} times. Include more of the surrounding lines.`)
          await writeFile(file, parts.join(input.new_text))
          return `Edited ${input.path}.`
        }
      }
    }
    case 'run_command': {
      const input = SCHEMAS.run_command.input.parse(raw)
      return {
        kind: 'command', title: input.command, detail: { command: input.command }, action: { kind: 'command', command: input.command }, preview: input.command,
        run: (signal, output) => (input.background ? host.serve(input.command) : runCommand(root, input.command, (input.timeout_seconds ?? 300) * 1000, signal, output))
      }
    }
    case 'update_plan':
      SCHEMAS.update_plan.input.parse(raw)
      return { kind: 'tool', title: 'Update plan', detail: {}, action: null, preview: '', run: async () => 'The plan is shown to the user.' }
  }
}

async function readText(file: string, name: string): Promise<string> {
  if (!existsSync(file)) throw new Error(`${name} does not exist`)
  const data = await readFile(file)
  if (data.length > 5_000_000) throw new Error(`${name} is too large to read`)
  if (data.subarray(0, 8000).includes(0)) throw new Error(`${name} is not a text file`)
  return data.toString('utf8')
}

class CommandFailed extends Error {}

function runCommand(cwd: string, command: string, timeout: number, signal: AbortSignal, output: (text: string) => void): Promise<string> {
  return new Promise((done, fail) => {
    const { child, stop: end } = spawnShell(cwd, command)
    let text = ''
    let why = ''
    // The shell's own children must stop as well, so the whole group is ended.
    const stop = (reason: string): void => {
      why ||= reason
      end()
    }
    const cancel = (): void => stop('Stopped by the user')
    const timer = setTimeout(() => stop(`Stopped after ${timeout / 1000} seconds`), timeout)
    signal.addEventListener('abort', cancel, { once: true })
    if (signal.aborted) cancel()
    const collect = (data: Buffer): void => {
      const part = data.toString()
      text = (text + part).slice(-200_000)
      output(part)
    }
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    child.on('error', (error) => { clearTimeout(timer); signal.removeEventListener('abort', cancel); fail(error) })
    child.on('close', (code) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      // The end of the output is where the result and the errors are.
      const tail = text.length > MAX_RESULT ? `[Earlier output left out]\n${text.slice(-MAX_RESULT)}` : text
      if (code === 0 && !why) done(tail.trim() || 'The command finished with no output.')
      else fail(new CommandFailed(`${tail.trim()}\n[${why || `Exit code ${code}`}]`.trim()))
    })
  })
}

function parseInput(input: unknown): unknown {
  if (typeof input !== 'string') return input
  try {
    return JSON.parse(input || '{}')
  } catch {
    throw new Error('The arguments were not valid JSON. Send them again.')
  }
}

/** Runs one call through the permission policy and reports it as it happens. Never throws. */
export async function runTool(root: string, call: ToolCall, host: SessionHost, signal: AbortSignal, extensions: McpTools | null = null): Promise<ToolResult> {
  const result = (text: string, ok: boolean): ToolResult => ({ id: call.id, name: call.name, text: clip(text), ok })
  let tool: Prepared
  try {
    if (extensions?.has(call.name)) {
      const input = parseInput(call.input)
      const text = JSON.stringify(input ?? {}, null, 2).slice(0, 20_000)
      const title = call.name.replace(/^mcp__(.+?)__/, '$1: ')
      tool = { kind: 'tool', title, detail: { text }, action: { kind: 'tool' }, preview: text, run: (stop) => extensions.call(call.name, input, stop) }
    } else {
      if (!Object.hasOwn(SCHEMAS, call.name)) throw new Error(`There is no tool called ${call.name}`)
      const input = parseInput(call.input)
      tool = prepare(root, call.name as ToolName, input, host)
      if (call.name === 'update_plan') {
        host.emit({ type: 'plan', steps: (input as { steps: PlanStep[] }).steps })
        return result('The plan is shown to the user.', true)
      }
    }
  } catch (error) {
    const text = error instanceof z.ZodError ? `Invalid arguments: ${error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}` : (error as Error).message
    return result(text, false)
  }
  if (signal.aborted) return result('Stopped by the user before this ran.', false)
  const started = Date.now()
  let waited = 0
  host.emit({ type: 'tool-start', callId: call.id, kind: tool.kind, title: tool.title, detail: tool.detail })
  const end = (text: string, ok: boolean, shown = text): ToolResult => {
    host.log(`${call.name} ${ok ? 'took' : 'failed after'} ${Date.now() - started - waited} ms${waited > 50 ? `, and ${waited} ms waiting for approval` : ''}`)
    host.emit({ type: 'tool-end', callId: call.id, ok, detail: { output: shown.slice(-60_000) } })
    return result(text, ok)
  }
  try {
    if (tool.action) {
      const name = tool.detail.files?.[0] ?? ''
      const title = { command: 'Run a command', edit: `${call.name === 'write_file' ? 'Write' : 'Edit'} ${name}`, read: `Read ${name}`, network: 'Use the network', tool: `Use ${tool.title}` }[tool.action.kind]
      const asked = Date.now()
      const decision = await host.approve({ ...tool.action, title, detail: tool.preview })
      waited = Date.now() - asked
      if (decision === 'reject') return end('The user declined this action.', false)
      if (decision === 'cancel' || signal.aborted) return end('Stopped by the user before this ran.', false)
    }
    const text = await tool.run(signal, (part) => host.emit({ type: 'tool-output', callId: call.id, text: part }))
    return end(text, true)
  } catch (error) {
    return end((error as Error).message, false)
  }
}
