import { useState, useEffect, useRef } from 'preact/hooks'
import { profiles, codecs, formatSize } from './quality.mjs'
import { bench } from './benchmark.mjs'
import { Icon, download, Warning } from './ui.jsx'
import { readContacts, restoreV1Contacts } from './contacts-store.mjs'

const MATRIX_HS_KEY = 'clarity-matrix-homeserver'
const MATRIX_MOD_KEY = 'clarity-matrix-module'
const stored = k => { try { return localStorage.getItem(k) || '' } catch { return '' } }

function MicLevel({ track }) {
  const progress = useRef()
  useEffect(() => {
    if (!track || !window.AudioContext) return
    const ctx = new AudioContext()
    const source = ctx.createMediaStreamSource(new MediaStream([track]))
    const analyser = ctx.createAnalyser()
    source.connect(analyser)
    const data = new Uint8Array(512)
    const timer = setInterval(() => {
      analyser.getByteTimeDomainData(data)
      if (progress.current) progress.current.value = Math.min(100, Math.max(...data) - Math.min(...data))
    }, 80)
    return () => { clearInterval(timer); source.disconnect(); ctx.close() }
  }, [track])
  return track ? <progress aria-label="Microphone level" value={0} max={100} ref={progress}/> : null
}

export function QualitySelector({ media, state, compact = false }) {
  const { profile } = state.options
  return <label class={compact ? 'choose' : 'field'}>
    {compact && <Icon name="SlidersHorizontal" size={17}/>}
    {compact ? <span>{profile === 'auto' ? 'Auto · up to 4K' : profiles[profile].label}</span> : 'Video quality'}
    <select aria-label="Video quality" value={profile} disabled={state.busy.video || state.sharing}
      onChange={e => media.change({ profile: e.target.value, ceiling: 0 })}>
      {Object.entries(profiles).map(([id, p]) => <option value={id}>{p.label}</option>)}
    </select>
    {compact && <Icon name="ChevronDown" size={17}/>}
  </label>
}

function CompressionTest({ target, preferred }) {
  const cancel = useRef()
  const [running, setRunning] = useState('')
  const [results, setResults] = useState([])
  useEffect(() => () => cancel.current?.abort(), [])
  async function run() {
    const controller = cancel.current = new AbortController()
    const selected = codecs.includes(preferred) ? [preferred] : codecs
    setResults([])
    for (const codec of selected) {
      if (controller.signal.aborted) return
      setRunning(codec)
      let result
      try {
        const data = await bench(target, codec, controller.signal)
        result = data.actual + ' · ' + data.decoded + '/16 frames · ' + data.elapsed + ' ms'
      } catch (err) { result = err.message === 'Unavailable' ? 'Unavailable' : 'Could not finish' }
      if (controller.signal.aborted) return
      setResults(previous => [...previous, [codec,result]])
    }
    setRunning('')
  }
  return <div>
    <p class="small">Test this browser with 16 sample frames per codec. Timing includes encoding and decoding. Live calls use WebRTC and can perform differently.</p>
    <button class="secondary full" disabled={!!running} onClick={run}>{running ? 'Testing '+running+'…' : 'Test compression'}</button>
    <div class="metrics" aria-live="polite">{results.map(([codec, line])=><div><span>{codec}</span><strong>{line}</strong></div>)}</div>
  </div>
}

export function Settings({ call, s, close, open }) {
  const [devices, setDevices] = useState([])
  const [code, setCode] = useState('')
  const [hs, setHs] = useState(() => stored(MATRIX_HS_KEY))
  const [savedHs, setSavedHs] = useState(() => stored(MATRIX_HS_KEY))
  const [modUrl, setModUrl] = useState(() => stored(MATRIX_MOD_KEY))
  const [mxUser, setMxUser] = useState('')
  const [mxPass, setMxPass] = useState('')
  const [mxStatus, setMxStatus] = useState('')
  const [restoreArm, setRestoreArm] = useState(false)
  const [dataStatus, setDataStatus] = useState('')
  function saveMatrix() {
    try {
      if (hs.trim()) localStorage.setItem(MATRIX_HS_KEY, hs.trim()); else localStorage.removeItem(MATRIX_HS_KEY)
      if (modUrl.trim()) localStorage.setItem(MATRIX_MOD_KEY, modUrl.trim()); else localStorage.removeItem(MATRIX_MOD_KEY)
      setSavedHs(hs.trim())
      setMxStatus(hs.trim()
        ? 'Saved. Homeserver: ' + hs.trim() + '. You can now attempt sign-in — Clarity will report the real result.'
        : 'Saved. No homeserver configured, so synced sign-in stays disabled.')
    } catch (e) { setMxStatus('Could not save (' + e.message + ').') }
  }
  async function tryMatrix() {
    const homeserver = savedHs.trim(), mod = modUrl.trim()
    if (!homeserver) { setMxStatus('Not configured — add a homeserver URL first.'); return }
    if (!mod) {
      setMxStatus('Homeserver saved, but no Matrix SDK module URL is configured, so sign-in cannot start from this page. The full Matrix client ships as repository code; this page never simulates a signed-in state.')
      return
    }
    setMxStatus('Loading the Matrix SDK from the configured module URL…')
    try {
      const sdk = await import(/* @vite-ignore */ mod)
      if (!sdk?.createClient) throw Error('the module at that URL is not a Matrix SDK (no createClient export)')
      const client = sdk.createClient({ baseUrl: homeserver })
      const res = await client.login('m.login.password', { user: mxUser.trim(), password: mxPass })
      setMxStatus('Signed in as ' + (res?.user_id || mxUser.trim()) + ' on ' + homeserver +
        '. This build does not keep the session yet, so synced threads are not active — nothing was faked or stored.')
    } catch (e) {
      setMxStatus('Sign-in failed: ' + (e?.message || 'unknown error') + '. Nothing was stored and no session was created.')
    }
  }
  function doRestore() {
    if (!restoreArm) { setRestoreArm(true); return }
    const { contacts, status } = restoreV1Contacts(localStorage)
    setRestoreArm(false)
    setDataStatus(status === 'corrupt'
      ? 'Your v1 contacts data could not be read, so nothing was changed.'
      : 'Restored ' + contacts.length + ' contacts from your v1 data. Reopen Contacts to see them.')
  }
  const syncCount = (() => { try { return readContacts()?.filter(c => c.syncState === 'on').length ?? 0 } catch { return 0 } })()
  const m = call.media
  const o = s.options
  const idle = !call.session
  const config = profiles[o.profile]
  useEffect(() => {
    const md = navigator.mediaDevices
    const refresh = () => md?.enumerateDevices?.().then(setDevices).catch(() => {})
    refresh()
    md?.addEventListener?.('devicechange', refresh)
    return () => md?.removeEventListener?.('devicechange', refresh)
  }, [s.camera, s.mic])
  function device(name, key, kind) {
    return <label class="field">{name}
      <select value={o[key]} onChange={e => m.change({ [key]: e.target.value })}
        disabled={key === 'camera' && (s.busy.video || s.sharing) || key === 'mic' && s.busy.audio}>
        <option value="">System default</option>
        {devices.filter(d => d.kind === kind && d.deviceId).map((d, i) =>
          <option value={d.deviceId}>{d.label || name + ' ' + (i+1)}</option>)}
      </select>
    </label>
  }
  function check(label, key) {
    return <label class="checkbox"><input type="checkbox" checked={o[key]}
      onChange={e => m.change({ [key]: e.target.checked })}/>{label}</label>
  }
  return <>
    <QualitySelector media={m} state={s}/>
    <p class="small">Target {config.width} × {config.height} at {config.fps} fps. {s.capture ?
      'Current capture ' + formatSize(s.capture) + ' at ' + (s.capture.fps || '—') + ' fps.' : 'Camera is off.'} Actual quality depends on both devices and the network. 4K can use substantial data and battery.</p>
    <div class="row stretch">
      <button class="secondary" disabled={s.sharing} onClick={() => m.toggle('video')}><Icon name={s.camera ? 'VideoOff' : 'Video'}/>{s.camera ? 'Camera off' : 'Camera on'}</button>
      <button class="secondary" onClick={() => m.toggle('audio')}><Icon name={s.mic ? 'MicOff' : 'Mic'}/>{s.mic ? 'Mute' : 'Mic on'}</button>
    </div>
    <MicLevel track={s.microphone}/>
    <Warning>{s.warning}</Warning>
    {device('Camera', 'camera', 'videoinput')}
    {device('Microphone', 'mic', 'audioinput')}
    {'setSinkId' in HTMLMediaElement.prototype && device('Speaker', 'speaker', 'audiooutput')}
    {navigator.mediaDevices?.getSupportedConstraints?.().backgroundBlur && check('Blur background on this device', 'blur')}
    <details>
      <summary>Advanced quality settings</summary>
      <label class="field">Preferred video codec
        <select value={o.codec} disabled={!idle} onChange={e => m.change({ codec: e.target.value })}>
          <option value="">Auto · best available</option>
          {codecs.map(name => <option value={name}>{name === 'H265' ? 'H.265 / HEVC' : name === 'H264' ? 'H.264' : name}</option>)}
          <option value="browser">Browser default</option>
        </select>
      </label>
      <p class="small">Applies when starting a call. Both browsers must support the codec. Auto considers real-time encoding and decoding support.</p>
      <label class="field">Upload limit
        <select value={o.ceiling} onChange={e => m.change({ ceiling: +e.target.value })}>
          <option value={0}>Preset · up to {config.mbps} Mbps</option>
          {[1,3,5,10,15,20,30,40,50].map(n => <option value={n}>{n} Mbps</option>)}
        </select>
      </label>
      {idle && window.VideoEncoder && window.VideoDecoder && <CompressionTest key={o.profile+o.codec} target={config} preferred={o.codec}/>}
      {check('Echo cancellation', 'echo')}
      {check('Noise suppression', 'noise')}
      {check('Automatic microphone level', 'gain')}
    </details>
    {idle && <>
      <button class="secondary full" onClick={() => { close(); call.loopback() }}><Icon name="MonitorPlay"/> Run video test</button>
      <details>
        <summary>Pair with codes</summary>
        <p class="small">Use this when the link service is unavailable. Send the whole code privately. It contains the setup key and network details. Both people need this version of Clarity.</p>
        <button class="secondary full" onClick={() => { close(); call.pair() }}>Create pairing code</button>
        <label class="field">Received an invite code?<textarea rows="2" placeholder="Paste C2 code" value={code} onInput={e => setCode(e.target.value)} maxLength={50000}/></label>
        <button class="secondary full" disabled={!code.trim()} onClick={() => { close(); call.pair(code.trim()) }}>Create reply</button>
      </details>
    </>}
    <details>
      <summary>Saved messages (Matrix)</summary>
      <p class="small">Optional synced messages and contact sync run on a Matrix homeserver you choose, end-to-end encrypted (Megolm). The homeserver still sees metadata such as who you message and when. Sign-in here is real or it doesn't happen: Clarity loads the SDK from the module URL you set and reports the actual result — it never fakes a connection.</p>
      <label class="field">Homeserver URL
        <input type="url" placeholder="https://matrix.example.org" value={hs} onInput={e => setHs(e.target.value)}/>
      </label>
      <label class="field">Matrix SDK module URL
        <input type="url" placeholder="https://…/matrix-js-sdk.js" value={modUrl} onInput={e => setModUrl(e.target.value)}/>
      </label>
      <button class="secondary full" onClick={saveMatrix}>Save Matrix settings</button>
      {savedHs && <>
        <label class="field">Matrix user ID
          <input type="text" placeholder="@you:example.org" value={mxUser} onInput={e => setMxUser(e.target.value)} autoComplete="username"/>
        </label>
        <label class="field">Password
          <input type="password" value={mxPass} onInput={e => setMxPass(e.target.value)} autoComplete="current-password"/>
        </label>
        <button class="secondary full" disabled={!mxUser.trim() || !mxPass} onClick={tryMatrix}>Sign in to Saved messages</button>
      </>}
      {mxStatus && <p class="small" role="status">{mxStatus}</p>}
    </details>
    <details>
      <summary>Privacy & contact sync</summary>
      <p class="small"><strong>Importing</strong> copies contacts from your phone once — you pick them, and the copy lives on this device. <strong>Sync</strong> is different: it keeps <em>selected</em> Clarity contacts the same across <strong>your</strong> devices, encrypted. The default is local-only, sync off.</p>
      {!savedHs ? <>
        <label class="checkbox"><input type="checkbox" checked={false} disabled/> Contact sync</label>
        <p class="small">Sign in to Saved messages (Matrix) to enable sync.</p>
      </> : <>
        <p class="small">{syncCount} contact{syncCount === 1 ? ' is' : 's are'} marked “Sync this contact”. Pause sync, remove a local copy or delete the synced copy from that contact's card in Contacts.</p>
        <p class="small">Sync applies when Saved messages (Matrix) is connected; until then your choices are recorded on this device only.</p>
      </>}
      <label class="checkbox"><input type="checkbox" checked={false} disabled/> Find me by phone number</label>
      <p class="small">Not available — Clarity has no phone directory, and your number is never uploaded for lookup.</p>
      <label class="checkbox"><input type="checkbox" checked={false} disabled/> Live captions (on this device)</label>
      <p class="small">Captions need the on-device speech module (whisper.cpp WebAssembly, ~40 MB model). It is not installed on this deployment, so captions are unavailable. Nothing you say is uploaded either way.</p>
    </details>
    <details>
      <summary>Advanced security & contacts data</summary>
      <label class="checkbox"><input type="checkbox" checked={false} disabled/> Strict AES-256 media encryption (SFrame)</label>
      <p class="small">Not available: no reviewed SFrame (RFC 9605) integration has been validated for this browser stack, so strict mode stays off. Calls still use WebRTC's built-in DTLS-SRTP encryption.</p>
      <button class="secondary full" onClick={doRestore}>{restoreArm ? 'Tap again to restore v1 contacts' : 'Restore v1 contacts data'}</button>
      <p class="small">Restore rebuilds your contacts from the original v1 data, which migration never changed. Contacts added or edited since then are replaced by the v1 set.</p>
      {dataStatus && <p class="small" role="status">{dataStatus}</p>}
    </details>
    <button class="text-action" onClick={() => open('privacy')}><Icon name="ShieldCheck" size={18}/> Calling privacy</button>
    <button class="primary full" onClick={close}>Done</button>
  </>
}

const val = (n, unit) => n == null ? '—' : n + unit
export function Stats({ s, call }) {
  const data = s.stats
  const target = profiles[s.options.profile]
  const remote = s.remoteState.camera || s.remoteState.sharing
  const local = s.camera || s.sharing
  const rows = [
    ['Camera or screen', s.capture],
    ...(!s.loop ? [['Sending', local ? data?.sent : null], ['Other end receives', local ? s.peerVideo : null]] : []),
    [s.loop ? 'Decoded on this device' : 'Receiving', remote ? data?.received : null]
  ]
  const samples = call.samples.slice(-40).map(x => (s.loop ? x.received : x.sent)?.bitrateMbps || 0)
  const top = Math.max(1, ...samples)
  return <>
    <p class="small">{s.loop ? 'This test sends your camera through WebRTC on this device. Internet performance can differ.' :
      'The other browser reports the video size it decoded. This can differ from your camera resolution.'}</p>
    <div class="metrics">
      <div><span>Target</span><strong>{target.label}</strong></div>
      {rows.map(([label, v]) => <div><span>{label}</span><strong>{formatSize(v)}{v?.width && v.fps != null ? ' · ' + v.fps + ' fps' : ''}</strong></div>)}
      {!s.loop && <div><span>Send codec</span><strong>{data?.sent?.codec || '—'}</strong></div>}
      <div><span>Receive codec</span><strong>{data?.received?.codec || '—'}</strong></div>
      {!s.loop && <div><span>Upload</span><strong>{val(data?.sent?.bitrateMbps,' Mbps')}</strong></div>}
      <div><span>Download</span><strong>{val(data?.received?.bitrateMbps,' Mbps')}</strong></div>
      <div><span>Round trip</span><strong>{val(data?.rttMs,' ms')}</strong></div>
      <div><span>Jitter</span><strong>{val(data?.jitterMs,' ms')}</strong></div>
      <div><span>Packet loss</span><strong>{val(data?.packetLossPct,'%')}</strong></div>
      {!s.loop && <div><span>Send limitation</span><strong>{data?.limitation || '—'}</strong></div>}
      {!s.loop && <div><span>Connection</span><strong>{data?.relay == null ? '—' : data.relay ? 'TURN relay' : 'Direct'}</strong></div>}
      {!s.loop && s.adaptRung && <div><span>Adaptive quality</span><strong>{s.adaptRung}</strong></div>}
    </div>
    {samples.length > 1 && <><p class="small">{s.loop ? 'Received' : 'Sent'} video bitrate over time</p>
      <svg viewBox="0 0 320 42" role="img" aria-label="Recent bitrate"><polyline fill="none" stroke="#008976" stroke-width="2" points={samples.map((n,i) => i*319/(samples.length-1)+','+(39-36*n/top)).join(' ')}/></svg></>}
    {data?.limitation === 'cpu' && <p>Try 30 fps or one resolution lower to reduce processor load.</p>}
    {data?.limitation === 'bandwidth' && <p>Your connection is limiting detail. Try stronger Wi-Fi or a lower target.</p>}
    <QualitySelector media={call.media} state={s}/>
    <button class="secondary full" disabled={!call.samples.length} onClick={() => download({ samples: call.samples }, 'stats')}><Icon name="Download"/> Download stats</button>
  </>
}

export function Chat({ call, s }) {
  const [text, setText] = useState('')
  const bottom = useRef()
  useEffect(() => {
    if (s.unread) call.set({ unread: 0 })
    bottom.current?.scrollIntoView({ block: 'nearest' })
  }, [s.messages])
  return <>
    <p class="small">Messages disappear when the call ends.</p>
    <div class="messages" role="log">
      {s.messages.map(msg => <p class={msg.mine ? 'mine' : ''}>{msg.text}</p>)}
      <div ref={bottom}/>
    </div>
    <form class="row" onSubmit={e => { e.preventDefault(); call.message(text); setText('') }}>
      <input type="text" maxLength="1000" placeholder="Type a message" aria-label="Message" value={text} onInput={e => setText(e.target.value)}/>
      <button class="primary" aria-label="Send message" disabled={!text.trim() || !s.ready}><Icon name="Send"/></button>
    </form>
  </>
}
