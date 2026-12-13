import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handleRoom, memoryStore, TTL, MAX_BODY, iceConfig } from '../server/rooms.mjs'
import { token, digest, inviteKey, seal, openPacket, parseInvite, safetyCode, lockBackup, unlockBackup } from '../src/crypto.mjs'
import { rankCodecs, sampleVideo, profiles, resolution, videoConstraints } from '../src/quality.mjs'

const url = new URL('https://clarity.example/')
function api() {
  const store = memoryStore()
  const call = (data, now = 100, origin = url.origin) => handleRoom(new Request(url, {
    method: 'POST', headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify(data)
  }), store, { NO_STUN: '1' }, now)
  return { call, store }
}

test('AES-GCM binds room and direction, rejects changed data and wrong keys', async () => {
  const key = await inviteKey(token())
  const data = { name: 'Friend', desc: 'session data' }
  const packet = await seal(key, 'id/offer', data)
  assert.notEqual(packet, await seal(key, 'id/offer', data))
  assert.deepEqual(await openPacket(key, 'id/offer', packet), data)
  await assert.rejects(openPacket(key, 'id/answer', packet))
  await assert.rejects(openPacket(key, 'other/offer', packet))
  await assert.rejects(openPacket(await inviteKey(token()), 'id/offer', packet))
  await assert.rejects(openPacket(key, 'id/offer', (packet[0] === 'a' ? 'b' : 'a') + packet.slice(1)))
})
test('Only canonical same-site invitations and Clarity Jitsi links are accepted', () => {
  const secret = token(), id = token(16)
  const fragment = '#call=' + id + '.' + secret
  assert.deepEqual(parseInvite(url.href + fragment, url), { id, secret })
  for (const invalid of ['https://other.test/', 'https://abc@clarity.example/', 'javascript:alert(1)', url + '?id=x', url + 'other/']) {
    assert.throws(() => parseInvite(invalid + fragment, url))
  }
  assert.throws(() => parseInvite('https://meet.jit.si.example/clarity-room', url))
  assert.ok(parseInvite('https://meet.jit.si/clarity-old-room', url).group)
})
test('Server enforces size, JSON, same origin and a 10-minute deadline', async () => {
  const { call, store } = api()
  const auth = token()
  const create = { action: 'create', proof: token(), auth }
  assert.equal((await call(create, 0, 'https://other.test')).status, 403)
  assert.equal((await call({ ...create, extra: 'z'.repeat(MAX_BODY) })).status, 413)
  assert.equal((await call({ ...create, auth: 'x' })).status, 400)
  const { id } = await (await call(create)).json()
  assert.equal((await call({ action: 'poll', auth, id }, 100 + TTL)).status, 410)
  assert.equal(await store.get(id), undefined)
})
test('One guest wins even with two simultaneous requests. Only host may admit.', async () => {
  const { call, store } = api()
  const auth = token(), secret = token(), proof = await digest('join/' + secret)
  const { id } = await (await call({ action: 'create', auth, proof })).json()
  const packet = token(70)
  const join = { id, action: 'knock', auth: token(), proof, packet }
  assert.equal((await call({ ...join, proof: token() })).status, 403)
  const other = { ...join, auth: token() }
  const r = await Promise.all([call(join), call(other)])
  assert.deepEqual(r.map(x => x.status).sort(), [200,409])
  const winners = r[0].ok ? join : other
  const host = { id, auth }, guest = { id, auth: winners.auth }
  assert.equal((await call({ id, action: 'poll', auth: token() })).status, 403)
  assert.equal((await call({ ...guest, action: 'offer', packet })).status, 409)
  assert.equal((await call({ ...guest, action: 'answer', packet })).status, 409)
  assert.equal((await (await call({ ...host, action: 'poll' })).json()).packet, packet)
  assert.equal((await call({ ...host, action: 'offer', packet })).status, 200)
  assert.equal((await call({ ...host, action: 'offer', packet })).status, 409)
  assert.equal((await call({ ...host, action: 'answer', packet })).status, 409)
  assert.equal((await call({ ...guest, action: 'answer', packet })).status, 200)
  assert.equal((await call({ ...guest, action: 'answer', packet })).status, 409)
  const row = JSON.stringify((await store.get(id)).data)
  assert(![auth, secret, proof, guest.auth].some(x => row.includes(x)))
  assert.equal((await call({ id, auth: token(), action: 'close' })).status, 403)
  assert.equal((await call({ ...guest, action: 'close' })).status, 200)
  assert.equal((await call(join)).status, 410)
})
test('Backup integrity and password', async () => {
  const list = [{ name: 'Test contact' }]
  const backup = await lockBackup(list, 'test passphrase only')
  assert(!JSON.stringify(backup).includes(list[0].name))
  assert.deepEqual(await unlockBackup(backup, 'test passphrase only'), list)
  await assert.rejects(unlockBackup(backup, 'wrong password'))
})
test('Ephemeral TURN credentials never include the long-lived secret', async () => {
  const config = { TURN_SECRET: token(), TURN_URLS: 'turn:relay.example:3478,turns:relay.example:443' }
  const [, relay] = await iceConfig(config, 100000)
  assert.match(relay.username, /^3700:/)
  assert.equal(relay.urls.length, 2)
  assert(!JSON.stringify(relay).includes(config.TURN_SECRET))
})
test('Same DTLS fingerprint pair produces the same code at both ends', async () => {
  const a = { sdp: 'a=fingerprint:sha-256 AA:BB:CC\r\n' }
  const b = { sdp: 'a=fingerprint:sha-256 DD:EE:FF\r\n' }
  const code = (localDescription, remoteDescription) => safetyCode({ localDescription, remoteDescription })
  assert.equal(await code(a,b), await code(b,a))
  assert.notEqual(await code(a,b), await code(a,a))
})
test('Real-time capability hints and 1440p/4K settings', () => {
  const rx = { AV1: 1, H265: 1, VP9: 1, H264: 2 }
  assert.equal(rankCodecs({ AV1: 2, H265: 2 }, rx)[0], 'AV1')
  assert.equal(rankCodecs({ AV1: -2, H265: 2, VP9: 1 }, rx)[0], 'H265')
  assert.equal(rankCodecs({ AV1: 1, H264: 2 }, rx, 'AV1')[0], 'AV1')
  assert.equal(videoConstraints({ profile:'q30' }).width.ideal, 2560)
  assert.equal(videoConstraints({ profile:'u60' }).height.ideal, 2160)
  assert.equal(resolution(profiles.u30), '4K')
  assert.equal(resolution({ width: 2160, height: 3840 }), '4K')
  assert.notEqual(resolution({ width: 2880, height: 2160 }), '4K')
})
test('Quality readings separate outbound limits and actual inbound dimensions', () => {
  const sample = sampleVideo(new Map([
    ['t', { type: 'outbound-rtp', kind: 'video', frameWidth: 3840, frameHeight: 2160, qualityLimitationReason: 'cpu' }],
    ['r', { type: 'inbound-rtp', kind: 'video', frameWidth: 1280, frameHeight: 720, packetsLost: 1, packetsReceived: 99 }]
  ]))
  assert.equal(sample.sent.width, 3840)
  assert.equal(sample.received.width, 1280)
  assert.equal(sample.limitation, 'cpu')
  assert.equal(sample.packetLossPct, 1)
})
