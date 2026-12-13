// The same finite state machine backs the Netlify function and local Node server.
import { digest, token } from '../src/crypto.mjs'

export const TTL = 10 * 60 * 1000
export const MAX_BODY = 50000
const valid = (s, n) => typeof s === 'string' && s.length === n && /^[\w-]+$/.test(s)
const packetOK = (p, limit) => typeof p === 'string' && p.length >= 38 && p.length <= limit && /^[\w-]+$/.test(p)
const reply = (status, body = {}) => Response.json(body, {
  status, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
})

// Optional coturn REST credentials. Never send a long-lived TURN secret to a browser.
export async function iceConfig(config, now) {
  const iceServers = config.NO_STUN === '1' ? [] : [{ urls: 'stun:stun.l.google.com:19302' }]
  if (config.TURN_URLS && config.TURN_SECRET) {
    const urls = config.TURN_URLS.split(',').map(s => s.trim()).filter(s => /^turns?:[^\s@]+$/i.test(s))
    if (!urls.length) throw Error('TURN configuration')
    const username = Math.floor(now / 1000 + 3600) + ':' + token(12)
    const enc = new TextEncoder()
    const key = await crypto.subtle.importKey('raw', enc.encode(config.TURN_SECRET), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'])
    const mac = await crypto.subtle.sign('HMAC', key, enc.encode(username))
    iceServers.push({ urls, username, credential: btoa(String.fromCharCode(...new Uint8Array(mac))) })
  }
  return iceServers
}

export async function handleRoom(req, store, config = {}, now = Date.now()) {
  if (req.method !== 'POST') return reply(405)
  if (req.headers.get('origin') !== new URL(req.url).origin ||
      !/^application\/json(;|$)/i.test(req.headers.get('content-type') || '')) return reply(403)
  if (Number(req.headers.get('content-length')) > MAX_BODY) return reply(413)
  let body
  try {
    const bytes = await req.arrayBuffer()
    if (bytes.byteLength > MAX_BODY) return reply(413)
    body = JSON.parse(new TextDecoder().decode(bytes))
  } catch { return reply(400) }
  if (!valid(body?.auth, 43)) return reply(400)
  const { action, proof, packet } = body
  const hash = await digest('role/' + body.auth)
  if (action === 'create') {
    if (!valid(proof, 43)) return reply(400)
    const id = token(16)
    const room = { host: hash, proof: await digest('proof/' + proof), until: now + TTL, stage: 'waiting' }
    const iceServers = await iceConfig(config, now)
    if (!await store.create(id, room)) return reply(409)
    return reply(201, { id, ttl: TTL, iceServers })
  }
  const { id } = body
  if (!valid(id, 22)) return reply(400)
  const row = await store.get(id)
  if (!row) return reply(410)
  const { data, etag } = row
  if (data.until <= now) {
    await store.remove(id)
    return reply(410)
  }
  const host = hash === data.host
  const guest = hash === data.guest
  const ttl = data.until - now
  if (action === 'knock') {
    if (host || !valid(proof, 43) || !packetOK(packet, 768)) return reply(400)
    if (await digest('proof/' + proof) !== data.proof) return reply(403)
    if (data.stage !== 'waiting') return reply(409)
    const iceServers = await iceConfig(config, now)
    const next = { ...data, stage: 'pending', guest: hash, packet }
    if (!await store.replace(id, etag, next)) return reply(409)
    return reply(200, { ttl, iceServers })
  }
  if (!host && !guest) return reply(403)
  if (action === 'close') {
    await store.remove(id)
    return reply(200)
  }
  if (action === 'poll') {
    const deliver = host ? ['pending', 'answered'] : ['offered']
    return reply(200, { ttl, stage: data.stage, packet: deliver.includes(data.stage) ? data.packet : undefined })
  }
  if ((action === 'offer' && host && data.stage === 'pending') ||
      (action === 'answer' && guest && data.stage === 'offered')) {
    if (!packetOK(packet, 48000)) return reply(400)
    const stage = action === 'offer' ? 'offered' : 'answered'
    if (!await store.replace(id, etag, { ...data, stage, packet })) return reply(409)
    return reply(200)
  }
  return reply(409)
}

export function memoryStore() {
  const rows = new Map()
  return {
    async get(id) { return rows.get(id) },
    async create(id, data) {
      if (rows.size >= 1000 || rows.has(id)) return false
      rows.set(id, { data, etag: 1 })
      return true
    },
    async replace(id, etag, data) {
      if (etag !== rows.get(id)?.etag) return false
      rows.set(id, { data, etag: etag + 1 })
      return true
    },
    async remove(id) { rows.delete(id) },
    sweep(now) { for (const [id, row] of rows) if (row.data.until <= now) rows.delete(id) }
  }
}
