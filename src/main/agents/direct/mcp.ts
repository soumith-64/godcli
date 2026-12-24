import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { McpLaunch } from '../types'
import type { ToolSpec } from './tools'

interface Known {
  client: Client
  tool: string
}

/** Connects to the person's extension servers on behalf of a model that has no agent program of its own. */
export class McpTools {
  readonly specs: ToolSpec[] = []
  private readonly known = new Map<string, Known>()
  private readonly clients: Client[] = []

  static async connect(servers: McpLaunch[], cwd: string, env: NodeJS.ProcessEnv, log: (line: string) => void): Promise<McpTools> {
    const tools = new McpTools()
    await Promise.all(servers.map(async (server) => {
      const client = new Client({ name: 'neurodesk-ai', version: '1.0.0' })
      try {
        const transport = server.url
          ? new StreamableHTTPClientTransport(new URL(server.url), { requestInit: { headers: server.headers } })
          : new StdioClientTransport({ command: server.command, args: server.args, cwd, env: { ...(env as Record<string, string>), ...server.env }, stderr: 'ignore' })
        // The SDK's own transport types disagree under exactOptionalPropertyTypes.
        await client.connect(transport as Parameters<Client['connect']>[0], { timeout: 30_000 })
        const { tools: listed } = await client.listTools(undefined, { timeout: 30_000 })
        tools.clients.push(client)
        for (const t of listed) {
          const name = `mcp__${server.name}__${t.name}`.replace(/[^\w-]/g, '_').slice(0, 64)
          if (tools.known.has(name)) continue
          tools.known.set(name, { client, tool: t.name })
          tools.specs.push({ name, description: (t.description ?? t.name).slice(0, 2000), schema: t.inputSchema as ToolSpec['schema'] })
        }
      } catch (error) {
        log(`Extension ${server.name} did not start: ${(error as Error).message}`)
        await client.close().catch(() => {})
      }
    }))
    // Servers finish connecting in any order; a stable list keeps the provider's cache useful.
    tools.specs.sort((a, b) => a.name.localeCompare(b.name))
    return tools
  }
  has(name: string): boolean {
    return this.known.has(name)
  }
  async call(name: string, input: unknown, signal: AbortSignal): Promise<string> {
    const { client, tool } = this.known.get(name)!
    const result = await client.callTool({ name: tool, arguments: (input ?? {}) as Record<string, unknown> }, undefined, { signal, timeout: 300_000 })
    const text = ((result.content ?? []) as { type: string; text?: string }[]).map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join('\n')
    if (result.isError) throw new Error(text || 'The extension reported an error')
    return text || 'Done.'
  }
  close(): void {
    for (const c of this.clients) void c.close().catch(() => {})
  }
}
