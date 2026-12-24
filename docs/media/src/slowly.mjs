// Puts a small proxy in front of a scripted model server so replies arrive at a readable pace on film.
import { createServer, request } from 'node:http'

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

export async function slowly(target, { before = 550, perEvent = 38 } = {}) {
  const server = createServer((req, res) => {
    const up = request(target.url + req.url, { method: req.method, headers: { ...req.headers, host: new URL(target.url).host } }, async (from) => {
      res.writeHead(from.statusCode, from.headers)
      await sleep(before)
      let text = ''
      for await (const chunk of from) text += chunk
      for (const event of text.split(/(?<=\n\n)/)) {
        res.write(event)
        if (/delta/.test(event)) await sleep(perEvent)
      }
      res.end()
    })
    up.on('error', () => res.destroy())
    req.pipe(up)
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((done) => { server.closeAllConnections(); server.close(() => done()) }).then(() => target.close())
  }
}
