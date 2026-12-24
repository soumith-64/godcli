import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { ModelServer, Step } from './model-servers'

export type DirectStep = Step | { tools: Extract<Step, { tool: string }>[] } | { status: number; body: unknown } | { silent: true }
type Data = Record<string, unknown>

/** Speaks the four interfaces NeuroDesk calls directly, so its own agent loop runs without an account. */
export async function directServer(steps: DirectStep[], google = ['gemini-flash-latest']): Promise<ModelServer & { headers: Record<string, unknown>[] }> {
  const requests: Data[] = []
  const headers: Record<string, unknown>[] = []
  let turn = 0
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const data = JSON.parse(Buffer.concat(chunks).toString() || '{}') as Data
    const url = req.url!
    const json = (value: unknown, status = 200): void => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
    headers.push(req.headers)
    if (req.headers['x-goog-api-key'] === 'wrong-key') return json({ error: { code: 400, message: 'API key not valid. Please pass a valid API key.' } }, 400)
    if (req.method === 'GET' && url.startsWith('/v1beta/models')) {
      return json({ models: [
        ...google.map((id) => ({ name: `models/${id}`, displayName: id, inputTokenLimit: 1_000_000, supportedGenerationMethods: ['generateContent'] })),
        { name: 'models/gemini-2.5-flash-preview-tts', supportedGenerationMethods: ['generateContent'] }, { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] }
      ] })
    }
    const claude = {
      id: 'claude-opus-5-6', type: 'model', display_name: 'Claude Opus 5.6', created_at: '2026-12-01T00:00:00Z', lifecycle: 'active', max_input_tokens: 1_000_000, max_tokens: 128_000,
      capabilities: { image_input: { supported: true }, thinking: { supported: true, types: { adaptive: { supported: true }, enabled: { supported: false } } }, effort: { supported: true, low: { supported: true }, medium: { supported: true }, high: { supported: true }, xhigh: null, max: { supported: true } } }
    }
    if (url.startsWith('/v1/models/')) return json(claude)
    if (url.startsWith('/v1/models')) return json(req.headers['anthropic-version'] ? { data: [claude], has_more: false, first_id: claude.id, last_id: claude.id } : { data: [{ id: 'gpt-6', created: 2 }, { id: 'gpt-5', created: 1 }, { id: 'gpt-6-audio', created: 3 }, { id: 'grok-5', created: 4 }] })
    if (url === '/router/models') {
      const tools = { supported_parameters: ['tools'], context_length: 131_072 }
      const price = (each: string): Data => ({ pricing: { prompt: each, completion: each } })
      return json({ data: [
        { id: 'big/paid', name: 'Paid', created: 9, ...tools, ...price('0.01') }, { id: 'a/chat:free', name: 'Chat (free)', created: 8, ...tools, ...price('0') },
        { id: 'b/coder:free', name: 'Coder (free)', created: 2, ...tools, ...price('0') }, { id: 'c/no-tools:free', name: 'No tools (free)', created: 7, context_length: 131_072, ...price('0') }
      ] })
    }
    if (url === '/api/pull') {
      res.writeHead(200, { 'content-type': 'application/x-ndjson' })
      const lines = data.model === 'missing:1b' ? [{ error: 'pull model manifest: file does not exist' }] : [{ status: 'pulling manifest' }, { status: 'pulling abc', digest: 'abc', total: 1000, completed: 400 }, { status: 'pulling abc', digest: 'abc', total: 1000, completed: 1000 }, { status: 'success' }]
      return void res.end(lines.map((l) => JSON.stringify(l)).join('\n'))
    }
    if (url === '/api/version') return json({ version: '0.20.0' })
    if (url === '/api/tags') return json({ models: [{ name: 'talker:1b' }, { name: 'worker:8b', details: { parameter_size: '8B' } }] })
    if (url === '/api/show') return json({ capabilities: data.model === 'worker:8b' ? ['completion', 'tools'] : ['completion'], model_info: { 'x.context_length': 32_768 } })

    if (url === '/api/embed') {
      // Texts about the same subject point the same way, even when they share no word.
      const about = [/colou?r|theme|palette/i, /database|sql|schema/i]
      return json({ embeddings: (data.input as string[]).map((t) => about.map((p) => (p.test(t) ? 1 : 0.01))) })
    }

    requests.push({ ...data, url })
    const step = steps[turn++] ?? { text: 'Done.' }
    if ('silent' in step) return
    if ('status' in step) return json(step.body, step.status)
    if ('tools' in step) {
      // Several calls in one reply, in Google's format.
      const parts = step.tools.map((t) => ({ functionCall: { name: t.tool, args: t.input } }))
      return void res.writeHead(200, { 'content-type': 'text/event-stream' }).end(`data: ${JSON.stringify({ candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP' }] })}\n\n`)
    }
    const words = 'text' in step ? step.text.split(/(?<= )/) : []
    const event = (value: Data): void => void res.write(`data: ${JSON.stringify(value)}\n\n`)
    if (url === '/api/chat') {
      res.writeHead(200, { 'content-type': 'application/x-ndjson' })
      const line = (value: Data): void => void res.write(`${JSON.stringify(value)}\n`)
      for (const w of words) line({ message: { role: 'assistant', content: w }, done: false })
      if ('tool' in step) line({ message: { role: 'assistant', content: '', tool_calls: [{ function: { name: step.tool, arguments: step.input } }] }, done: false })
      line({ message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 100, eval_count: 20 })
      return void res.end()
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    if (url.includes(':streamGenerateContent')) {
      const usageMetadata = { promptTokenCount: 100, candidatesTokenCount: 15, thoughtsTokenCount: 5 }
      for (const w of words) event({ candidates: [{ content: { role: 'model', parts: [{ text: w }] } }], usageMetadata })
      const parts = 'tool' in step ? [{ functionCall: { name: step.tool, args: step.input }, thoughtSignature: `signed-${turn}` }] : []
      event({ candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP' }], usageMetadata })
    } else if (url.endsWith('/chat/completions')) {
      const delta = (d: Data): void => event({ choices: [{ index: 0, delta: d, finish_reason: null }] })
      for (const w of words) delta({ content: w })
      if ('tool' in step) {
        const args = JSON.stringify(step.input)
        delta({ tool_calls: [{ index: 0, id: `call_${turn}`, type: 'function', function: { name: step.tool, arguments: args.slice(0, 5) } }] })
        delta({ tool_calls: [{ index: 0, function: { arguments: args.slice(5) } }] })
      }
      event({ choices: [{ index: 0, delta: {}, finish_reason: 'text' in step ? 'stop' : 'tool_calls' }] })
      event({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 20 } })
      res.write('data: [DONE]\n\n')
    } else if (url === '/v1/responses') {
      for (const w of words) event({ type: 'response.output_text.delta', delta: w })
      event({ type: 'response.output_item.done', item: 'text' in step
        ? { type: 'message', id: `msg_${turn}`, role: 'assistant', content: [{ type: 'output_text', text: step.text }] }
        : { type: 'function_call', id: `fc_${turn}`, call_id: `call_${turn}`, name: step.tool, arguments: JSON.stringify(step.input) } })
      event({ type: 'response.completed', response: { usage: { input_tokens: 100, output_tokens: 20, input_tokens_details: { cached_tokens: 10 } } } })
    } else {
      const send = (value: Data): void => void res.write(`event: ${value.type}\ndata: ${JSON.stringify(value)}\n\n`)
      send({ type: 'message_start', message: { id: `msg_${turn}`, type: 'message', role: 'assistant', model: data.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 100, output_tokens: 1 } } })
      if ('text' in step) {
        send({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
        for (const w of words) send({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: w } })
      } else {
        send({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: `toolu_${turn}`, name: step.tool, input: {} } })
        send({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(step.input) } })
      }
      send({ type: 'content_block_stop', index: 0 })
      send({ type: 'message_delta', delta: { stop_reason: 'text' in step ? 'end_turn' : 'tool_use', stop_sequence: null }, usage: { output_tokens: 20 } })
      send({ type: 'message_stop' })
    }
    res.end()
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  Object.assign(process.env, { GOOGLE_GEMINI_BASE_URL: url, OPENAI_BASE_URL: `${url}/v1`, XAI_BASE_URL: `${url}/v1`, GROQ_BASE_URL: `${url}/v1`, OPENROUTER_BASE_URL: `${url}/router`, ANTHROPIC_BASE_URL: url, OLLAMA_HOST: url })
  return { url, requests, headers, close: () => new Promise((done) => { server.closeAllConnections(); server.close(() => done()) }) }
}
