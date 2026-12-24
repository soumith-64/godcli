import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'

// A small extension server: one tool, which shows that its secret value arrived.
const server = new McpServer({ name: 'fixture', version: '1.0.0' })
server.registerTool('greet', { description: 'Greets someone', inputSchema: { name: z.string() } }, async ({ name }) => ({
  content: [{ type: 'text', text: `Hello ${name}, secret has ${process.env.FIXTURE_TOKEN?.length ?? 0} letters` }]
}))
await server.connect(new StdioServerTransport())
