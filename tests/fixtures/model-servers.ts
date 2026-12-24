import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import type { McpServer } from '../../src/shared/types'

/** One scripted model reply: either plain text or a tool call. */
export type Step = { text: string } | { tool: string; input: Record<string, unknown> }
/** The sample extension server, as the person would set it up. */
export const FIXTURE_EXTENSION: McpServer = {
  id: 'one', name: 'fixture', command: process.execPath, args: [join(import.meta.dirname, 'mcp-server.mjs')], url: '', secrets: ['FIXTURE_TOKEN'], enabled: true
}

export interface ModelServer {
  url: string
  requests: Record<string, unknown>[]
  close(): Promise<void>
}

const body = async (req: IncomingMessage): Promise<Record<string, unknown>> => {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  return JSON.parse(Buffer.concat(chunks).toString() || '{}') as Record<string, unknown>
}
async function listen(server: Server, requests: Record<string, unknown>[]): Promise<ModelServer> {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests,
    close: () => new Promise((done) => { server.closeAllConnections(); server.close(() => done()) })
  }
}

/** Speaks enough of the Anthropic Messages API to drive the real Claude Code program without an account. */
export function anthropicServer(steps: Step[]): Promise<ModelServer> {
  const requests: Record<string, unknown>[] = []
  let turn = 0
  return listen(createServer(async (req, res) => {
    const data = await body(req)
    if (!req.url?.startsWith('/v1/messages') || req.url.includes('count_tokens')) {
      res.writeHead(req.url?.includes('count_tokens') ? 200 : 404, { 'content-type': 'application/json' }).end('{"input_tokens":10}')
      return
    }
    // Side requests (titles and the like) carry no tools and must not consume a scripted step.
    const main = Array.isArray(data.tools) && data.tools.length > 3
    if (main) requests.push(data)
    const step: Step = main ? (steps[turn++] ?? { text: 'Done.' }) : { text: 'ok' }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const send = (event: Record<string, unknown>): void => void res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
    send({ type: 'message_start', message: { id: `msg_${turn}`, type: 'message', role: 'assistant', model: data.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 120, output_tokens: 1 } } })
    if ('text' in step) {
      send({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
      for (const word of step.text.split(/(?<= )/)) send({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: word } })
    } else {
      send({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: `toolu_${turn}`, name: step.tool, input: {} } })
      send({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(step.input) } })
    }
    send({ type: 'content_block_stop', index: 0 })
    send({ type: 'message_delta', delta: { stop_reason: 'text' in step ? 'end_turn' : 'tool_use', stop_sequence: null }, usage: { output_tokens: 20 } })
    send({ type: 'message_stop' })
    res.end()
  }), requests)
}

/** Speaks enough of the OpenAI Responses API to drive the real Codex program without an account. */
export function openaiServer(steps: Step[]): Promise<ModelServer> {
  const requests: Record<string, unknown>[] = []
  let turn = 0
  return listen(createServer(async (req, res) => {
    const data = await body(req)
    if (!req.url?.endsWith('/responses')) {
      res.writeHead(404).end()
      return
    }
    requests.push(data)
    const step: Step = steps[turn++] ?? { text: 'Done.' }
    const id = `resp_${turn}`
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const send = (event: Record<string, unknown>): void => void res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
    send({ type: 'response.created', response: { id } })
    if ('text' in step) {
      const item = { type: 'message', role: 'assistant', id: `item_${turn}`, content: [{ type: 'output_text', text: step.text }] }
      send({ type: 'response.output_item.added', output_index: 0, item: { ...item, content: [] } })
      for (const delta of step.text.split(/(?<= )/)) send({ type: 'response.output_text.delta', item_id: item.id, output_index: 0, content_index: 0, delta })
      send({ type: 'response.output_item.done', output_index: 0, item })
    } else {
      // These two take plain text in place of named arguments.
      const item = step.tool === 'apply_patch' || step.tool === 'exec'
        ? { type: 'custom_tool_call', id: `item_${turn}`, call_id: `call_${turn}`, name: step.tool, input: step.input.patch ?? step.input.script }
        : { type: 'function_call', id: `item_${turn}`, call_id: `call_${turn}`, name: step.tool, arguments: JSON.stringify(step.input) }
      send({ type: 'response.output_item.done', output_index: 0, item })
    }
    send({ type: 'response.completed', response: { id, usage: { input_tokens: 100, input_tokens_details: { cached_tokens: 0 }, output_tokens: 20, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 120 } } })
    res.end()
  }), requests)
}
