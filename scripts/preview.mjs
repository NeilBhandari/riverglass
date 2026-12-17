// Run the same Worker handler over Node's outbound TLS stack for local previews.
import { createServer } from 'node:http'
import { parseArgs, parseEnv } from 'node:util'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { makeWorker } from '../worker/index.ts'
import { sandboxOrigin } from '../shared/stay.ts'

const { values } = parseArgs({ options: { port: { type: 'string' } } })
const preview = new URL(sandboxOrigin)
if (values.port !== undefined) {
  if (!/^\d{4,5}$/.test(values.port) || +values.port < 1024 || +values.port > 65535)
    throw Error('Choose a local port from 1024 to 65535.')
  preview.port = values.port
}
const { host, hostname, port, origin } = preview
const worker = makeWorker((url, options) => fetch(url, options), Date.now, origin)
const types = {
  '.html': 'text/html; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.bin': 'application/octet-stream',
  '.json': 'application/json',
}
async function serve(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cache-Control', 'no-store')
  const stop = (status) => {
    res.writeHead(status)
    res.end()
  }
  if (req.headers.host !== host || req.socket.remoteAddress !== hostname) return stop(403)
  const path = req.url
  if (path.startsWith('/api/')) {
    if (req.headers.origin !== origin) return stop(403)
    if (req.method !== 'POST') return stop(405)
    let size = 0
    const chunks = []
    for await (const chunk of req) {
      size += chunk.length
      if (size > 4096) return stop(413)
      chunks.push(chunk)
    }
    const request = new Request(origin + path, {
      method: 'POST',
      headers: req.headers,
      body: Buffer.concat(chunks),
    })
    const config = await readFile('worker/.env', 'utf8').catch((e) => {
      if (e.code === 'ENOENT') return ''
      throw e
    })
    const reply = await worker.fetch(request, parseEnv(config))
    res.writeHead(reply.status, Object.fromEntries(reply.headers))
    res.end(Buffer.from(await reply.arrayBuffer()))
    return
  }
  if (!['GET', 'HEAD'].includes(req.method)) return stop(405)
  const asset = path === '/' ? '/index.html' : path
  if (
    asset !== '/index.html' &&
    !/^\/riverglass-(?:tiles|overview|walk|city)\/[a-z0-9_.-]+\.(?:bin|json|jpg)$/i.test(asset)
  )
    return stop(404)
  let data = await readFile('dist-local' + asset).catch(() => null)
  if (!data) return stop(404)
  if (asset === '/index.html' && origin !== sandboxOrigin)
    data = Buffer.from(data.toString('utf8').replaceAll(sandboxOrigin, origin))
  res.writeHead(200, { 'Content-Type': types[extname(asset)], 'Content-Length': data.byteLength })
  res.end(req.method === 'GET' ? data : undefined)
}
createServer((req, res) => {
  serve(req, res).catch(() => {
    if (!res.headersSent) res.writeHead(500)
    res.end()
  })
}).listen(Number(port), hostname, () => console.log('Riverglass is ready at ' + origin))
