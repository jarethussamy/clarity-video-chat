import { captureInfo, videoConstraints, profiles, tune } from './quality.mjs'

export const defaults = {
  camera: '', mic: '', speaker: '', facing: 'user', echo: true, noise: true, gain: true,
  profile: 'auto', ceiling: 0, codec: '', blur: false
}

const stop = stream => stream?.getTracks().forEach(t => t.stop())
const permissionMessage = (err, kind) => {
  const device = kind === 'audio' ? 'microphone' : 'camera'
  if (err.name === 'NotFoundError') return 'No ' + device + ' found. You can still join without it.'
  if (err.name === 'NotReadableError') return 'Close other apps using your ' + device + ', then try again.'
  if (err.name === 'OverconstrainedError') return 'Try the default device or a lower video setting.'
  return 'Allow ' + device + ' access in site settings. Inside Snapchat, open this link in Chrome or Safari.'
}

export class Media {
  constructor(update, notify) {
    this.update = update
    this.notify = notify
    this.options = { ...defaults }
    this.tracks = {}
    this.generation = { audio: 0, video: 0, screen: 0 }
    this.busy = {}
    this.touched = {}
    this.senders = {}
  }
  current(kind) {
    return kind === 'video' ? this.tracks.screen || this.tracks.video || null : this.tracks.audio || null
  }
  state() {
    return { camera: !!this.tracks.video, mic: !!this.tracks.audio, sharing: !!this.tracks.screen }
  }
  refresh() {
    const track = this.current('video')
    this.update({
      ...this.state(), local: track ? new MediaStream([track]) : null,
      capture: captureInfo(track), microphone: this.tracks.audio, busy: { ...this.busy },
      options: { ...this.options }
    })
    this.notify(this.state())
  }
  async sync(kind) {
    const sender = this.senders[kind]
    if (!sender) return
    const source = this.current(kind)
    try {
      await sender.replaceTrack(source)
      if (kind === 'video') await tune(sender, this.options, !!this.tracks.screen)
    } catch {
      if (this.senders[kind] === sender) this.update({ warning: 'Could not switch devices. Try a lower resolution or rejoin.' })
    }
  }
  setOptions(values) {
    Object.assign(this.options, values)
    this.update({ options: { ...this.options } })
  }
  async change(values) {
    this.setOptions(values)
    if (values.ceiling !== undefined) await tune(this.senders.video, this.options, !!this.tracks.screen)
    if (['camera', 'facing', 'profile', 'blur'].some(k => k in values) && this.tracks.video) {
      if ('camera' in values || 'facing' in values) this.disable('video')
      await this.enable('video')
    }
    if (['mic', 'echo', 'noise', 'gain'].some(k => k in values) && this.tracks.audio) await this.enable('audio')
  }
  disable(kind) {
    this.generation[kind]++
    this.busy[kind] = false
    this.tracks[kind]?.stop()
    delete this.tracks[kind]
    this.refresh()
    this.sync(kind === 'screen' ? 'video' : kind)
  }
  toggle(kind) {
    this.touched[kind] = true
    this.update({ warning: '' })
    if (this.tracks[kind] || this.busy[kind]) this.disable(kind)
    else this.enable(kind)
  }
  start() {
    // Never re-enable something the person explicitly switched off.
    for (const kind of ['audio', 'video']) {
      if (!this.tracks[kind] && !this.busy[kind] && !this.touched[kind]) this.enable(kind)
    }
  }
  async enable(kind) {
    const gen = ++this.generation[kind]
    const opts = this.options
    this.busy[kind] = true
    this.update({ busy: { ...this.busy } })
    let stream
    try {
      if (kind === 'screen') {
        const p = profiles[opts.profile]
        stream = await navigator.mediaDevices.getDisplayMedia({ video: {
          width: { max: p.width }, height: { max: p.height }, frameRate: { max: Math.min(30, p.fps) }
        }, audio: false })
      } else {
        const constraints = kind === 'video' ? videoConstraints(opts) : {
          echoCancellation: opts.echo, noiseSuppression: opts.noise, autoGainControl: opts.gain,
          ...(opts.mic ? { deviceId: { exact: opts.mic } } : {})
        }
        // Reuse a live camera when only the target format changes.
        if (kind === 'video' && this.tracks.video) {
          if (!opts.blur && navigator.mediaDevices.getSupportedConstraints().backgroundBlur) constraints.backgroundBlur = false
          await this.tracks.video.applyConstraints(constraints)
          if (gen !== this.generation[kind]) return
          await tune(this.senders.video, opts, !!this.tracks.screen)
          return
        }
        stream = await navigator.mediaDevices.getUserMedia({ [kind]: constraints })
      }
      if (gen !== this.generation[kind]) return stop(stream)
      const track = stream.getTracks()[0]
      if (kind !== 'audio') track.contentHint = kind === 'screen' ? 'text' : opts.profile === 'auto' ? '' : 'detail'
      this.tracks[kind]?.stop()
      this.tracks[kind] = track
      track.onended = () => { if (this.tracks[kind] === track) this.disable(kind) }
      await this.sync(kind === 'screen' ? 'video' : kind)
    } catch (err) {
      if (gen !== this.generation[kind]) return
      if (stream && !stream.getTracks().includes(this.tracks[kind])) stop(stream)
      if (kind !== 'screen' || err.name !== 'NotAllowedError') {
        this.update({ warning: kind === 'screen' ? 'Screen sharing is unavailable in this browser.' : permissionMessage(err, kind) })
      }
    } finally {
      if (gen === this.generation[kind]) {
        this.busy[kind] = false
        this.refresh()
        if (kind === 'video' && this.options.blur && this.tracks.video && !this.tracks.video.getSettings().backgroundBlur) {
          this.update({ warning: 'Your camera did not apply background blur. Your background may be visible.' })
        }
      }
    }
  }
  release() {
    this.senders = {}
    for (const kind in this.generation) {
      ++this.generation[kind]
      this.tracks[kind]?.stop()
    }
    this.tracks = {}
    this.busy = {}
    this.touched = {}
    this.refresh()
  }
}
