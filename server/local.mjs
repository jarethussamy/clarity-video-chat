import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { MAX_BODY, handleRoom, memoryStore } from './rooms.mjs'

const store = memoryStore()

// Lab mode (CLARITY_LAB=1): also serve the SHIPPED Netlify function
// handlers (signaling v2 + turn) at their real paths, with @netlify/blobs
// redirected to an in-memory shim, so the two-peer lab exercises the
// actual production signaling code — not the legacy rooms.mjs protocol,
// which now only backs the modular src lineage's /api/room route.
let shippedFunctions = null
if (process.env.CLARITY_LAB === '1') {
  const { register } = await import('node:module')
  register(new URL('../tests/lab-blobs-hook.mjs', import.meta.url))
  const signaling = (await import('../netlify/functions/signaling.js')).default
  const turn = (await import('../netlify/functions/turn.js')).default
  shippedFunctions = {
    '/.netlify/functions/signaling': signaling,
    '/.netlify/functions/turn': turn,
  }
}

async function callShippedFunction(handler, req, url) {
  const parts = []
  for await (const chunk of req) parts.push(chunk)
  const body = Buffer.concat(parts)
  const request = new Request(url, {
    method: req.method,
    headers: req.headers,
    body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
  })
  const result = await handler(request)
  return result
}
const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain' }
const headers = (await readFile('public/_headers', 'utf8')).split('\n').filter(line => line.startsWith('  ')).map(line => {
  const sep = line.indexOf(':')
  return [line.slice(0, sep).trim(), line.slice(sep + 1).trim()]
})
setInterval(() => store.sweep(Date.now()), 60000).unref()
const rate = new Map()
setInterval(() => rate.clear(), 60000).unref()
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, (req.headers['x-forwarded-proto'] === 'https' ? 'https://' : 'http://') + req.headers.host)
    for (const [name, value] of headers) res.setHeader(name, value)
    if (shippedFunctions && shippedFunctions[url.pathname]) {
      const result = await callShippedFunction(shippedFunctions[url.pathname], req, url)
      res.writeHead(result.status, Object.fromEntries(result.headers))
      return res.end(Buffer.from(await result.arrayBuffer()))
    }
    if (url.pathname === '/api/room') {
      const ip = req.socket.remoteAddress
      rate.set(ip, (rate.get(ip) || 0) + 1)
      if (rate.get(ip) > 160) return res.writeHead(429).end()
      if (req.method !== 'POST') return res.writeHead(405).end()
      let size = 0
      const parts = []
      for await (const chunk of req) {
        if ((size += chunk.length) > MAX_BODY) return res.writeHead(413).end()
        parts.push(chunk)
      }
      const request = new Request(url, { method: 'POST', headers: req.headers, body: Buffer.concat(parts) })
      const result = await handleRoom(request, store, process.env)
      res.writeHead(result.status, Object.fromEntries(result.headers))
      return res.end(Buffer.from(await result.arrayBuffer()))
    }
    const path = url.pathname === '/' ? '/index.html' : url.pathname
    if (!/^\/[\w.-]+$/.test(path) || !types[extname(path)]) return res.writeHead(404).end()
    if (process.env.CLARITY_LAB === '1' && path === '/peer.html') {
      res.setHeader('X-Frame-Options','SAMEORIGIN')
      res.setHeader('Content-Security-Policy', res.getHeader('Content-Security-Policy').replace("frame-ancestors 'none'", "frame-ancestors 'self'"))
    }
    if (process.env.CLARITY_LAB === '1' && path === '/lab.html') {
      res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'")
    }
    const content = await readFile('dist' + path)
    res.writeHead(200, { 'Content-Type': types[extname(path)] })
    res.end(content)
  } catch { res.writeHead(404).end() }
})
const portArg = process.argv.indexOf('--port')
const port = Number(portArg > 0 ? process.argv[portArg+1] : process.env.PORT || 8080)
server.listen(port, process.env.HOST || '127.0.0.1', () => console.log('Clarity listening on port ' + port))
