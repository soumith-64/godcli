// Puts a small proxy in front of a scripted model server so replies arrive at a readable pace on film.
// {{folder}} in a reply becomes the folder the agent says it is working in, which a script cannot know beforehand.
import { createServer, request } from 'node:http'

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

export async function slowly(target, { before = 550, perEvent = 38 } = {}) {
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks)
    const folder = /working directory: (.+?)(?:\\n|\n|")/i.exec(body.toString())?.[1] ?? ''
    const up = request(target.url + req.url, { method: req.method, headers: { ...req.headers, host: new URL(target.url).host } }, async (from) => {
      res.writeHead(from.statusCode, from.headers)
      await sleep(before)
      let text = ''
      for await (const chunk of from) text += chunk
      text = text.replaceAll('{{folder}}', folder)
      for (const event of text.split(/(?<=\n\n)/)) {
        res.write(event)
        if (/delta/.test(event)) await sleep(perEvent)
      }
      res.end()
    })
    up.on('error', () => res.destroy())
    up.end(body)
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((done) => { server.closeAllConnections(); server.close(() => done()) }).then(() => target.close())
  }
}
