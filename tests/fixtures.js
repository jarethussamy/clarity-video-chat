// Local lab only. Never access a physical camera, microphone or outside STUN service.
window.tracks = []
window.apiBodies = []
window.failDevices = false
window.rtc = []
window.addEventListener('error', e => { window.testError = e.message })
const pc = window.RTCPeerConnection
window.RTCPeerConnection = class extends pc {
  constructor(config) { super({ ...config, iceServers: [] }); window.rtc.push(this) }
}
const capture = async ({ audio, video }) => {
  if (video && window.failDevices) throw new DOMException('Synthetic failure','NotAllowedError')
  let track
  if (video) {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { alpha: false })
    const resize = constraints => {
      canvas.width = constraints.width.ideal
      canvas.height = constraints.height.ideal
      ctx.fillStyle='#04485d'
      ctx.fillRect(0,0,canvas.width,canvas.height)
      ctx.fillStyle='#c3f5e6'
      ctx.font='bold ' + Math.floor(canvas.width/16)+'px system-ui'
      ctx.textAlign='center'
      ctx.fillText(canvas.width+' × '+canvas.height,canvas.width/2,canvas.height/2)
    }
    resize(video)
    track = canvas.captureStream(30).getVideoTracks()[0]
    track.applyConstraints = async options => resize(options)
    let n = 0
    const paint = setInterval(() => {
      if (track.readyState === 'ended') return clearInterval(paint)
      ctx.fillStyle = n % 2 ? '#0c8684' : '#2fae91'
      ctx.fillRect((n*32)%canvas.width,canvas.height*.6,40,100)
      n++
    }, 33)
  } else if (audio) {
    const ac = new AudioContext()
    const gain = ac.createGain()
    gain.gain.value = 0.0001
    const o = ac.createOscillator()
    const out = ac.createMediaStreamDestination()
    o.connect(gain).connect(out)
    o.start()
    track = out.stream.getAudioTracks()[0]
    const stop = track.stop.bind(track)
    track.stop = () => { stop(); ac.close() }
  }
  window.tracks.push(track)
  return new MediaStream([track])
}
navigator.mediaDevices.getUserMedia = capture
const route = window.fetch.bind(window)
window.apiRequests = []
// The shipped app talks to the Netlify function paths; the local lab
// server serves the real handlers there (see server/local.mjs). Anything
// else — external STUN helpers, CDNs, trackers — is a lab failure, so the
// synthetic peers can never leak onto the open internet.
const ALLOWED = /^\/.netlify\/functions\/(signaling|turn|invites)$/
window.fetch = (path, opts = {}) => {
  const url = String(path)
  if (!ALLOWED.test(url) && url !== '/api/room') throw new Error('Unexpected URL ' + url)
  const headers = {}
  try {
    new Headers(opts.headers || {}).forEach((v, k) => { headers[k] = v })
  } catch {}
  window.apiRequests.push({ url, method: opts.method || 'GET', body: opts.body || '', headers })
  if (opts.body) window.apiBodies.push(opts.body)
  return route(path, opts)
}
