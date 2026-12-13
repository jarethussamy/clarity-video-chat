// Numbers are capture targets and maximum sending rates, never a promised stream.
export const profiles = {
  auto: { label: 'Auto · up to 4K', width: 3840, height: 2160, fps: 30, mbps: 42 },
  u60: { label: '4K · 60 fps', width: 3840, height: 2160, fps: 60, mbps: 50 },
  u30: { label: '4K · 30 fps', width: 3840, height: 2160, fps: 30, mbps: 42 },
  q60: { label: '2K / 1440p · 60 fps', width: 2560, height: 1440, fps: 60, mbps: 34 },
  q30: { label: '2K / 1440p · 30 fps', width: 2560, height: 1440, fps: 30, mbps: 21 },
  f60: { label: '1080p · 60 fps', width: 1920, height: 1080, fps: 60, mbps: 17 },
  f30: { label: '1080p · 30 fps', width: 1920, height: 1080, fps: 30, mbps: 14 },
  hd:  { label: '720p · 30 fps', width: 1280, height: 720, fps: 30, mbps: 7 },
  low: { label: 'Data saver · 480p', width: 854, height: 480, fps: 24, mbps: 1.5 }
}

export const codecs = ['AV1', 'H265', 'VP9', 'H264', 'VP8']
const nameOf = c => c.mimeType.split('/')[1].toUpperCase()
export function videoConstraints(options) {
  const p = profiles[options.profile]
  return {
    width: { ideal: p.width, max: p.width }, height: { ideal: p.height, max: p.height },
    frameRate: { ideal: p.fps, max: p.fps },
    ...(options.camera ? { deviceId: { exact: options.camera } } : { facingMode: { ideal: options.facing } }),
    ...(options.blur ? { backgroundBlur: true } : {})
  }
}

export function captureInfo(track) {
  if (!track) return null
  const { width, height, frameRate } = track.getSettings()
  return { width, height, fps: frameRate && Math.round(frameRate) }
}

export function formatSize(s) {
  return s?.width && s?.height ? s.width + ' × ' + s.height : '—'
}

export function resolution(s) {
  if (!s?.width || !s?.height) return ''
  const min = Math.min(s.width, s.height)
  const max = Math.max(s.width, s.height)
  return min >= 2160 && max >= 3840 ? '4K' : min >= 1440 && max >= 2560 ? '1440p' : min + 'p'
}

// Hints only. Some browsers cannot estimate real-time performance.
async function probe(kind, codec, size) {
  const api = navigator.mediaCapabilities
  if (!api?.[kind]) return 0
  const config = {
    type: 'webrtc',
    video: { contentType: 'video/' + codec, width: size.width, height: size.height,
      bitrate: size.mbps * 1e6, framerate: size.fps }
  }
  try {
    const result = await Promise.race([api[kind](config), new Promise(resolve => setTimeout(resolve, 650))])
    if (!result) return 0
    if (!result.supported || !result.smooth) return -2
    return result.powerEfficient ? 2 : 1
  } catch { return 0 }
}

export async function sendHints(options, track) {
  const size = { ...profiles[options.profile], ...captureInfo(track) }
  const supported = globalThis.RTCRtpSender?.getCapabilities?.('video')?.codecs.map(nameOf) || []
  const choices = codecs.filter(c => supported.includes(c))
  const scores = await Promise.all(choices.map(c => probe('encodingInfo', c, size)))
  return {
    width: size.width, height: size.height, fps: size.fps, mbps: size.mbps,
    codecs: Object.fromEntries(choices.map((c, i) => [c, scores[i]])), prefer: options.codec
  }
}

// A receiver's preferences influence the other end's encoder. Exchange sender
// hints inside encrypted signaling and retain every recovery codec and profile.
export function rankCodecs(tx, rx, preference) {
  function score(c) {
    const a = tx?.[c]
    const b = rx[c]
    if (a == null || b == null) return -200
    const risky = a === -2 || b === -2
    if (c === preference) return 200
    const base = { AV1: 20, H265: 14, VP9: 12, H264: 7, VP8: 0 }[c]
    return base + (risky ? -90 : 0) + (a === 2 ? 17 : a === 1 ? 4 : 0) + (b === 2 ? 5 : 0)
  }
  return [...codecs].sort((a, b) => score(b) - score(a))
}

export async function preferVideo(transceiver, hints, options) {
  const caps = globalThis.RTCRtpReceiver?.getCapabilities?.('video')
  if (!transceiver?.setCodecPreferences || !caps?.codecs || options.codec === 'browser') return
  try {
    const sizes = hints && [hints.width, hints.height, hints.fps, hints.mbps].every(n => Number.isFinite(n) && n > 0 && n <= 8192)
      ? hints : profiles[options.profile]
    const usable = codecs.filter(c => caps.codecs.some(cap => nameOf(cap) === c))
    const scores = await Promise.all(usable.map(c => probe('decodingInfo', c, sizes)))
    const rx = Object.fromEntries(usable.map((c, i) => [c, scores[i]]))
    const tx = hints?.codecs ?? Object.fromEntries(usable.map(c => [c, 0]))
    const order = rankCodecs(tx, rx, hints?.prefer || options.codec)
    const rank = cap => order.includes(nameOf(cap)) ? order.indexOf(nameOf(cap)) : order.length
    transceiver.setCodecPreferences([...caps.codecs].sort((a, b) => rank(a) - rank(b)))
  } catch { /* Use the browser order on older implementations. */ }
}

export async function tune(sender, options, sharing = false) {
  if (!sender?.track) return
  const params = sender.getParameters()
  if (!params.encodings?.length) return
  const target = profiles[options.profile]
  for (const layer of params.encodings) {
    layer.maxBitrate = (options.ceiling || target.mbps) * 1e6
    layer.maxFramerate = sharing ? Math.min(30, target.fps) : target.fps
    layer.scaleResolutionDownBy = 1
  }
  params.degradationPreference = sharing || options.profile !== 'auto' ? 'maintain-resolution' : 'balanced'
  try {
    await sender.setParameters(params)
  } catch {
    const fallback = sender.getParameters()
    for (const layer of fallback.encodings || []) layer.maxBitrate = (options.ceiling || target.mbps) * 1e6
    try { await sender.setParameters(fallback) } catch { /* Browser-managed bitrate. */ }
  }
}

export function sampleVideo(report, last = {}) {
  const stats = [...report.values()]
  const find = kind => stats.find(s => s.type === kind && (s.kind ?? s.mediaType) === 'video' &&
    !/\/(rtx|red|ulpfec|flexfec-03)$/i.test(report.get(s.codecId)?.mimeType || ''))
  const incoming = find('inbound-rtp')
  const outgoing = find('outbound-rtp')
  const transport = stats.find(s => s.type === 'transport' && s.selectedCandidatePairId)
  const pair = report.get(transport?.selectedCandidatePairId) || stats.find(s => s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded')
  function video(row) {
    if (!row) return null
    const before = last[row.id]
    last[row.id] = row
    const bytes = s => s.bytesReceived ?? s.bytesSent ?? 0
    const frames = s => s.framesDecoded ?? s.framesEncoded
    const diff = before ? (row.timestamp - before.timestamp) / 1000 : 0
    const mbps = diff > 0 ? Math.max(0, (bytes(row) - bytes(before)) * 8 / diff / 1e6) : null
    const fps = row.framesPerSecond ?? (diff > 0 && frames(row) != null ? (frames(row) - frames(before)) / diff : null)
    const active = diff <= 0 || frames(row) == null || frames(row) > frames(before)
    return {
      width: active ? row.frameWidth : null, height: active ? row.frameHeight : null,
      fps: fps == null ? null : Math.round(fps), bitrateMbps: mbps == null ? null : +mbps.toFixed(3),
      codec: report.get(row.codecId)?.mimeType?.split('/')[1] || null,
      efficient: row.powerEfficientEncoder ?? row.powerEfficientDecoder ?? null
    }
  }
  const sent = video(outgoing)
  const received = video(incoming)
  const lost = Math.max(0, incoming?.packetsLost || 0)
  const count = (incoming?.packetsReceived || 0) + lost
  const result = {
    timestamp: new Date().toISOString(), sent, received,
    limitation: outgoing?.qualityLimitationReason ?? null,
    rttMs: pair?.currentRoundTripTime == null ? null : Math.round(pair.currentRoundTripTime * 1000),
    jitterMs: incoming?.jitter == null ? null : Math.round(incoming.jitter * 1000),
    packetLossPct: count ? +(100 * lost / count).toFixed(2) : null,
    relay: pair ? [pair.localCandidateId, pair.remoteCandidateId].some(id => report.get(id)?.candidateType === 'relay') : null
  }
  return { ...result, ...(received?.width ? received : sent) }
}
