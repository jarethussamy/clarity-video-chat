import { digest, inviteKey, openPacket, safetyCode, seal, token } from './crypto.mjs'
import { Media } from './media.mjs'
import { sendHints, preferVideo, tune, sampleVideo, profiles } from './quality.mjs'
import { AdaptationController, LADDER } from '../scripts/adaptation.mjs'
import { readContacts, writeContacts } from './contacts-store.mjs'

const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
const roomPath = '/api/room'
const empty = {
  phase: 'home', error: '', warning: '', invite: '', expires: 0, guest: '',
  remote: null, remoteState: {}, stats: null, peerVideo: null, safety: '', started: 0,
  messages: [], unread: 0, manual: '', manualReply: '', ready: false, loop: false, recipient: null,
  sec: 'securing', identityWarning: '', adaptNotice: '', adaptRung: '', rejoin: null
}
const safeName = s => String(s || '').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 40) || 'Guest'
const offline = 'Call links are unavailable on this site. Try again or pair with codes in Settings.'
const relayError = 'The connection failed. Try a different network or use a group room. Some networks need a TURN relay.'
const corrupt = 'The encrypted invitation could not be verified. Ask for a new link.'
const validDescription = (d, type) => d?.type === type && typeof d.sdp === 'string' && d.sdp.length < 35000 && /^a=fingerprint:sha-256 /im.test(d.sdp)

async function request(data, signal, keepalive = false) {
  const controller = new AbortController()
  const abort = () => controller.abort()
  const timer = setTimeout(abort, 12000)
  signal?.addEventListener('abort', abort, { once: true })
  try {
    const res = await fetch(roomPath, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data), credentials: 'same-origin', referrerPolicy: 'no-referrer', cache: 'no-store',
      signal: controller.signal, redirect: 'error', keepalive })
    if (res.status === 410) throw Error('This link has expired or the call has ended. Ask for a new invite.')
    if (res.status === 409) throw Error('This private call already has a guest. Ask for a new invite.')
    if (res.status === 403) throw Error(corrupt)
    if (res.status === 429) throw Error('Too many attempts. Wait a minute and try again.')
    if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) throw Error(offline)
    return await res.json()
  } catch (e) {
    if (e.name === 'AbortError' || e instanceof TypeError || e instanceof SyntaxError) throw Error(offline)
    throw e
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}

// Bundle the gathered candidates into the encrypted description. No raw SDP
// or candidate is ever sent separately to the room function.
async function describe(pc) {
  const description = pc.signalingState === 'have-remote-offer' ? await pc.createAnswer() : await pc.createOffer()
  await pc.setLocalDescription(description)
  if (pc.iceGatheringState !== 'complete') {
    await new Promise(resolve => {
      const finish = () => { clearTimeout(timer); pc.removeEventListener('icegatheringstatechange', changed); resolve() }
      const changed = () => { if (pc.iceGatheringState === 'complete') finish() }
      const timer = setTimeout(finish, pc.getConfiguration().iceServers?.some(x => x.credential) ? 6500 : 3200)
      pc.addEventListener('icegatheringstatechange', changed)
    })
  }
  const { type, sdp } = pc.localDescription
  return { type, sdp }
}

export class Call {
  constructor() {
    this.state = { ...empty }
    this.samples = []
    this.media = new Media(patch => this.set(patch), data => this.send({ type: 'devices', ...data }))
    this.media.refresh()
    this.base = new URL(location.pathname, location.origin)
  }
  set(patch) {
    this.state = { ...this.state, ...patch }
    this.onChange?.(this.state)
  }
  send(message) {
    if (this.channel?.readyState !== 'open' || this.channel.bufferedAmount > 65536) return false
    try { this.channel.send(JSON.stringify(message)); return true } catch { return false }
  }
  message(text) {
    if (!text.trim() || text.length > 1000) return
    if (!this.send({ type: 'chat', text })) return this.set({ warning: 'Your message could not be sent.' })
    this.set({ messages: [...this.state.messages.slice(-99), { mine: true, text }] })
  }
  bindChannel(session, channel) {
    if (this.session !== session || channel.label !== 'clarity-v2' || this.channel) return channel.close()
    this.channel = channel
    channel.onopen = () => {
      if (this.session !== session) return
      this.set({ ready: true })
      this.send({ type: 'devices', ...this.media.state() })
    }
    channel.onclose = () => { if (this.session === session) this.finish('The other person left the call.') }
    channel.onmessage = e => {
      if (this.session !== session || typeof e.data !== 'string' || e.data.length > 5000) return
      try {
        const msg = JSON.parse(e.data)
        if (msg.type === 'bye') this.finish('The other person left the call.')
        if (msg.type === 'devices') this.set({ remoteState: {
          mic: !!msg.mic, camera: !!msg.camera, sharing: !!msg.sharing
        } })
        if (msg.type === 'chat' && typeof msg.text === 'string' && msg.text.length <= 1000) {
          this.set({ messages: [...this.state.messages.slice(-99), { text: msg.text }], unread: this.state.unread + 1 })
        }
        if (msg.type === 'received') {
          const dims = [msg.width, msg.height, msg.fps]
          if (dims.every(n => Number.isInteger(n) && n >= 0 && n < 20000)) {
            this.set({ peerVideo: msg.width ? { width: msg.width, height: msg.height, fps: msg.fps } : null })
          }
        }
      } catch { /* Ignore unknown control messages. */ }
    }
  }
  async box(session, kind, data) {
    return seal(session.key, session.id + '/' + kind, data)
  }
  async unbox(session, kind, packet) {
    try { return await openPacket(session.key, session.id + '/' + kind, packet) }
    catch { throw Error(corrupt) }
  }
  async action(session, action, fields = {}) {
    if (this.session !== session) throw Error('Cancelled')
    const res = await request({ id: session.id, auth: session.auth, action, ...fields }, session.stop.signal)
    if (this.session !== session) throw Error('Cancelled')
    if (res.ttl) session.deadline = Date.now() + res.ttl
    if (res.iceServers) session.ice = res.iceServers
    return res
  }
  async run(session, job) {
    try { await job() } catch (err) {
      if (this.session === session && !session.connected) {
        this.finish(err.name === 'Error' ? err.message : 'Connection setup failed. Please make a fresh call.', true)
      }
    }
  }
  begin({ host, secret = token(), id, manual = false, loop = false }) {
    if (this.session) return
    if (!window.isSecureContext || !crypto.subtle || !window.RTCPeerConnection) {
      this.set({ error: 'Use a current version of Chrome, Safari or Firefox over HTTPS.' })
      return
    }
    const session = { host, id, secret, auth: token(), stop: new AbortController(),
      manual, loop, ice: manual ? [{ urls: 'stun:stun.l.google.com:19302' }] : [] }
    this.session = session
    this.samples = []
    this.set({ ...empty, phase: 'starting', loop })
    session.timeout = setTimeout(() => {
      if (this.session === session && !session.connected) this.finish('This invitation expired. Make a new call to try again.', true)
    }, 600000)
    if (!loop) this.media.start()
    return session
  }
  host(recipient) {
    const s = this.begin({ host: true })
    if (!s) return
    s.contactId = recipient?.id || null
    this.run(s, async () => {
      s.key = await inviteKey(s.secret)
      const { id } = await this.action(s, 'create', { proof: await digest('join/' + s.secret) })
      s.id = id
      const invite = this.base.href + '#call=' + id + '.' + s.secret
      this.set({ phase: 'waiting', invite, expires: s.deadline, recipient })
      await this.poll(s)
    })
  }
  join(invite, name) {
    const s = this.begin({ host: false, id: invite.id, secret: invite.secret })
    if (!s) return
    this.run(s, async () => {
      s.key = await inviteKey(s.secret)
      s.nonce = token(16)
      const packet = await this.box(s, 'knock', { name: safeName(name), nonce: s.nonce, hints: await this.hints() })
      await this.action(s, 'knock', { proof: await digest('join/' + s.secret), packet })
      s.claimed = true
      this.set({ phase: 'asking', expires: s.deadline })
      await this.poll(s)
    })
  }
  hints() {
    return sendHints(this.media.options, this.media.current('video'))
  }
  async poll(s) {
    let attempts = 0
    while (this.session === s && !s.connected) {
      await delay(this.state.phase === 'waiting' ? 2000 : 1100)
      if (this.session !== s || s.connected) return
      if (Date.now() > s.deadline) throw Error('This invitation expired. Please start a new call.')
      let res
      try {
        res = await this.action(s, 'poll')
        attempts = 0
      } catch (e) {
        if (e.message === offline && ++attempts <= 2) continue
        throw e
      }
      if (s.host && res.stage === 'pending') {
        if (this.state.phase === 'waiting') {
          const guest = await this.unbox(s, 'knock', res.packet)
          if (!/^[\w-]{22}$/.test(guest?.nonce)) throw Error(corrupt)
          if (this.session !== s) return
          s.nonce = guest.nonce
          s.hints = guest.hints
          this.set({ phase: 'admit', guest: safeName(guest.name), invite: '' })
        }
      } else if (!s.host && res.stage === 'offered') {
        this.set({ phase: 'connecting' })
        const offer = await this.unbox(s, 'offer/' + s.nonce, res.packet)
        const desc = await this.setup(s, offer)
        await this.action(s, 'answer', { packet: await this.box(s, 'answer/' + s.nonce, desc) })
        return
      } else if (s.host && res.stage === 'answered') {
        await this.acceptAnswer(s, res.packet)
        return
      }
    }
  }
  admit() {
    const s = this.session
    if (!s?.host || this.state.phase !== 'admit') return
    this.set({ phase: 'connecting' })
    this.run(s, async () => {
      const desc = await this.setup(s)
      const packet = await this.box(s, 'offer/' + s.nonce, { desc, hints: await this.hints() })
      await this.action(s, 'offer', { packet })
    })
  }
  async acceptAnswer(s, packet) {
    const answer = await this.unbox(s, 'answer/' + s.nonce, packet)
    if (!validDescription(answer, 'answer')) throw Error(corrupt)
    await s.pc.setRemoteDescription(answer)
    this.watch(s)
  }
  async setup(s, offer) {
    if (this.session !== s) throw Error('Cancelled')
    const pc = s.pc = new RTCPeerConnection({ iceServers: s.ice, bundlePolicy: 'max-bundle' })
    const remote = new MediaStream()
    pc.ontrack = e => {
      if (this.session !== s) return
      remote.addTrack(e.track)
      this.set({ remote: new MediaStream(remote.getTracks()) })
    }
    pc.onconnectionstatechange = () => {
      if (this.session !== s) return
      if (pc.connectionState === 'connected') this.connected(s)
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') this.onIceTrouble(s)
    }
    if (s.host) this.bindChannel(s, pc.createDataChannel('clarity-v2'))
    else {
      pc.ondatachannel = e => this.bindChannel(s, e.channel)
      if (!validDescription(offer?.desc, 'offer')) throw Error(corrupt)
      await pc.setRemoteDescription(offer.desc)
    }
    for (const kind of ['audio', 'video']) {
      const tr = s.host ? pc.addTransceiver(kind, { direction: 'sendrecv' }) :
        pc.getTransceivers().find(tr => tr.receiver.track.kind === kind)
      if (!tr || this.session !== s) throw Error(corrupt)
      tr.direction = 'sendrecv'
      this.media.senders[kind] = tr.sender
      await tr.sender.replaceTrack(this.media.current(kind))
      if (kind === 'video') await preferVideo(tr, offer?.hints || s.hints, this.media.options)
    }
    const desc = await describe(pc)
    if (!s.host && !s.manual) this.watch(s)
    return desc
  }
  // Bounded ICE restart: at most 3 restartIce() attempts with backoff
  // (1s, then checks at 2s/4s/8s). restartIce does not touch media tracks,
  // so mute/camera choices survive. If the transport never comes back the
  // call ends and a Rejoin action is surfaced for the host's contact
  // instead of looping forever.
  onIceTrouble(s) {
    if (this.session !== s) return
    if (s.iceRestarting) return
    s.iceRestarting = true
    s.iceAttempts = 0
    this.set({ phase: 'reconnecting' })
    const attempt = () => {
      if (this.session !== s) return
      if (s.pc?.connectionState === 'connected') return
      if (s.iceAttempts >= 3) {
        const recipient = this.state.recipient
        this.finish('Connection lost after several retries. Start a new call to try again.', true)
        if (recipient) this.set({ rejoin: recipient })
        return
      }
      s.iceAttempts += 1
      try { s.pc?.restartIce() } catch { /* Older browser: the give-up path still applies. */ }
      s.restartTimer = setTimeout(attempt, s.iceAttempts === 1 ? 2000 : s.iceAttempts === 2 ? 4000 : 8000)
    }
    s.restartTimer = setTimeout(attempt, 1000)
  }
  // Feed live stats through the shared adaptation policy. The monitor
  // ticks every 1200ms; the controller is fed at its own 2s cadence.
  // Only runs under the Auto preset; audio is never stepped down.
  adaptStep(s, stats) {
    if (s.loop || this.media.options.profile !== 'auto') { s.adapt = null; return }
    if (!s.adapt) { s.adapt = new AdaptationController(0); s.lastAdaptFeed = 0 }
    const now = Date.now()
    if (now - (s.lastAdaptFeed || 0) < 2000) return
    s.lastAdaptFeed = now
    const sample = {
      qualityLimitationReason: stats?.limitation ?? undefined,
      packetLossRatio: stats?.packetLossPct != null ? stats.packetLossPct / 100 : undefined,
      framesPerSecond: stats?.sent?.fps ?? undefined
    }
    const { action, rung } = s.adapt.feed(sample, profiles[this.media.options.profile].fps)
    if (action === 'down') {
      this.applyRung(rung)
      this.set({ adaptNotice: 'Video reduced to keep voices clear.', adaptRung: LADDER[rung].name })
    } else if (action === 'up') {
      this.applyRung(rung)
      this.set({ adaptNotice: '', adaptRung: LADDER[rung].name })
    }
  }
  async applyRung(rungIndex) {
    const sender = this.media.senders.video
    if (!sender?.track) return
    const rung = LADDER[rungIndex]
    try {
      const params = sender.getParameters()
      if (!params.encodings?.length) return
      for (const layer of params.encodings) {
        layer.maxBitrate = rung.maxBitrate
        layer.scaleResolutionDownBy = rung.scale
      }
      params.degradationPreference = 'balanced'
      await sender.setParameters(params)
    } catch { /* Browser-managed bitrate. */ }
  }
  // The user compared the safety codes out-of-band and they matched.
  confirmCodes() {
    const s = this.session
    if (!s || !this.state.safety) return
    s.codesConfirmed = true
    this.set({ sec: 'verified', identityWarning: '' })
  }
  // Persist this call's DTLS fingerprint as the contact's verified one.
  markVerified() {
    const s = this.session
    if (!s?.contactId || !this.state.safety) return false
    const contacts = readContacts()
    if (!contacts) return false
    try {
      writeContacts(localStorage, contacts.map(c => c.id === s.contactId
        ? { ...c, identityVerified: true, verifiedFingerprint: this.state.safety } : c))
    } catch { return false }
    this.set({ sec: 'verified', identityWarning: '' })
    return true
  }
  watch(s) {
    clearTimeout(s.connectTimeout)
    if (this.session !== s || s.connected) return
    if (![s.pc.localDescription, s.pc.remoteDescription].some(d => /^a=candidate:/m.test(d?.sdp))) {
      throw Error(s.loop ? 'The browser did not provide a local video test connection. Try a different browser.' :
        'Neither browser found a connection. Try a different network or browser. A TURN relay may be required.')
    }
    s.connectTimeout = setTimeout(() => { if (this.session === s && !s.connected) this.finish(relayError, true) }, 35000)
  }
  async connected(s) {
    clearTimeout(s.disconnect)
    clearTimeout(s.connectTimeout)
    clearTimeout(s.timeout)
    clearTimeout(s.restartTimer)
    s.iceRestarting = false
    s.iceAttempts = 0
    s.everConnected = true
    if (s.connected) return this.set({ phase: 'live' })
    s.connected = true
    this.discardRoom(s)
    this.set({ phase: 'live', started: Date.now(), manual: '', manualReply: '', invite: '' })
    this.monitor(s)
    if (s.loop) return
    await tune(this.media.senders.video, this.media.options)
    try {
      const safety = await safetyCode(s.pc)
      if (this.session === s) {
        let identityWarning = ''
        if (s.contactId && safety) {
          const contact = readContacts()?.find(c => c.id === s.contactId)
          if (contact?.identityVerified && contact.verifiedFingerprint && contact.verifiedFingerprint !== safety) {
            identityWarning = 'The safety code for this contact has changed since you verified it. Check with them through another channel before trusting this call.'
          }
        }
        this.set({ safety, sec: s.codesConfirmed ? 'verified' : 'unverified', identityWarning })
      }
    } catch {
      // Never invent a fingerprint: without one, protection is unavailable.
      if (this.session === s) this.set({ sec: 'unavailable' })
    }
  }
  monitor(s) {
    const history = {}
    s.stats = setInterval(async () => {
      try {
        const stats = sampleVideo(await s.pc.getStats(), history)
        if (this.session !== s) return
        this.samples.push(stats)
        if (this.samples.length > 3600) this.samples.shift()
        this.set({ stats })
        this.adaptStep(s, stats)
        const frame = stats.received
        this.send({ type: 'received', width: frame?.width || 0, height: frame?.height || 0, fps: frame?.fps || 0 })
      } catch { /* Stats are optional. */ }
    }, 1200)
  }
  pair(code = '') {
    const parts = code.trim().split('.')
    if (code && (code.length > 50000 || parts.length !== 3 || parts[0] !== 'C2' || !/^[\w-]{43}$/.test(parts[1]))) {
      this.set({ error: 'Paste a complete C2 invitation code.' })
      return
    }
    const s = this.begin({ host: !code, manual: true, secret: parts[1], id: 'manual' })
    if (!s) return
    this.run(s, async () => {
      s.key = await inviteKey(s.secret)
      s.nonce = 'manual'
      if (s.host) {
        const desc = await this.setup(s)
        const packet = await this.box(s, 'offer/manual', { desc, hints: await this.hints() })
        if (this.session === s) this.set({ phase: 'manual', manual: 'C2.' + s.secret + '.' + packet })
      } else {
        const offer = await this.unbox(s, 'offer/manual', parts[2])
        const desc = await this.setup(s, offer)
        const reply = await this.box(s, 'answer/manual', desc)
        if (this.session === s) this.set({ phase: 'reply', manualReply: 'R2.' + reply })
      }
    })
  }
  reply(code) {
    const s = this.session
    if (!s?.manual || this.state.phase !== 'manual') return
    if (!/^R2\.[\w-]{38,48000}$/.test(code.trim())) return this.set({ error: 'Paste the complete R2 reply.' })
    this.set({ phase: 'connecting', error: '' })
    this.run(s, () => this.acceptAnswer(s, code.trim().slice(3)))
  }
  loopback() {
    const s = this.begin({ host: true, loop: true })
    if (!s) return
    this.run(s, async () => {
      if (!this.media.tracks.video) await this.media.enable('video')
      if (!this.media.tracks.video || this.session !== s) throw Error('Allow camera access to run the video test.')
      const sender = s.other = new RTCPeerConnection()
      const receiver = s.pc = new RTCPeerConnection()
      const tr = sender.addTransceiver(this.media.tracks.video, { direction: 'sendonly' })
      this.media.senders.video = tr.sender
      receiver.ontrack = e => {
        if (this.session === s) this.set({ remote: new MediaStream([e.track]), remoteState: { camera: true } })
      }
      receiver.onconnectionstatechange = () => {
        if (this.session === s && !s.connected && receiver.connectionState === 'connected') this.connected(s)
      }
      const hints = await this.hints()
      await preferVideo(tr, hints, this.media.options)
      await receiver.setRemoteDescription(await describe(sender))
      await preferVideo(receiver.getTransceivers()[0], hints, this.media.options)
      await sender.setRemoteDescription(await describe(receiver))
      await tune(tr.sender, this.media.options)
      this.watch(s)
    })
  }
  discardRoom(s) {
    if (!s?.id || s.manual || s.closed || (!s.host && !s.claimed)) return
    s.closed = true
    request({ action: 'close', id: s.id, auth: s.auth }, undefined, true).catch(() => {})
  }
  finish(note = '', failed = false) {
    const s = this.session
    this.session = null
    if (s) {
      this.send({ type: 'bye' })
      s.stop.abort()
      this.discardRoom(s)
      for (const timer of [s.timeout, s.disconnect, s.connectTimeout, s.stats, s.restartTimer]) clearTimeout(timer)
      this.channel?.close()
      this.channel = null
      s.pc?.close()
      s.other?.close()
    }
    this.media.release()
    this.samples = []
    this.set({ ...empty, phase: note ? 'ended' : 'home', note, failed })
  }
}
