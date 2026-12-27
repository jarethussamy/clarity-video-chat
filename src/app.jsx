import { render } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { Call } from './call.mjs'
import { parseInvite, token } from './crypto.mjs'
import { formatSize, resolution } from './quality.mjs'
import { Contacts } from './contacts.jsx'
import { Messages } from './messages.jsx'
import { Settings, QualitySelector, Stats, Chat } from './settings.jsx'
import { Icon, Button, Modal, ShareLink, Privacy, Warning, Group, Help } from './ui.jsx'
import './app.css'

const call = new Call()
const modalTitles = { group: 'Group call', settings: 'Devices & quality', privacy: 'Call privacy',
  help: 'Help', more: 'Call controls', stats: 'Call quality', chat: 'In-call chat' }
function Clock({ from, until }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const elapsed = Math.max(0, Math.floor((from ? now - from : until - now) / 1000))
  return <time>{Math.floor(elapsed/60)}:{String(elapsed%60).padStart(2,'0')}</time>
}

const SEC_TEXT = { securing: 'Securing call…', unverified: 'Encrypted • identity unverified',
  verified: 'Verified', unavailable: 'Protection unavailable' }
function Header({ s, nav, tab, open }) {
  const idle = ['home','ended'].includes(s.phase)
  const livePhase = ['live','reconnecting'].includes(s.phase)
  const pillText = s.loop ? 'Video test' : livePhase ? (SEC_TEXT[s.sec] || SEC_TEXT.securing) : SEC_TEXT.securing
  return <header class="top"><div class="top-inner">
    <div class="brand"><img src="./clarity.svg" alt="" width="42" height="38"/>Clarity</div>
    {idle ? <nav aria-label="Main">
      {[['Messages','MessageCircle'],['Calls','Video'],['Contacts','UsersRound']].map(([page, icon]) => <button onClick={() => nav(page)} aria-current={tab === page ? 'page' : undefined}>
        <Icon size={19} name={icon}/>{page}</button>)}
    </nav> : <button class="status" onClick={() => open(s.loop ? 'stats' : 'privacy')}>
      <Icon size={17} name={s.loop ? 'MonitorPlay' : 'LockKeyhole'}/>{pillText} {s.phase === 'live' && <Clock from={s.started}/>}</button>}
    <div class="tools"><Button label="Help" icon="CircleQuestionMark" size={22} onClick={() => open('help')}/>
      <Button label="Settings" icon="Settings" size={22} onClick={() => open('settings')}/></div>
  </div></header>
}

function PermissionButtons({ s }) {
  return <>
    <Button className={s.mic ? 'device active' : 'device'} icon={s.mic ? 'Mic' : 'MicOff'} size={22}
      aria-pressed={s.mic} label={s.busy.audio ? 'Cancel microphone' : s.mic ? 'Mute' : 'Turn on microphone'} onClick={() => call.media.toggle('audio')}/>
    <Button className={s.camera ? 'device active' : 'device'} icon={s.camera ? 'Video' : 'VideoOff'} size={23}
      aria-pressed={s.camera} label={s.busy.video ? 'Cancel camera' : s.camera ? 'Turn off camera' : 'Turn on camera'} onClick={() => call.media.toggle('video')}/>
  </>
}

function Stream({ stream, mirror, main = false, remote = false, visible = true, speaker, id }) {
  const video = useRef()
  const [blocked, setBlocked] = useState(false)
  const play = () => {
    const v = video.current
    if (!v?.srcObject) return
    v.play()?.then(() => setBlocked(false)).catch(e => { if (e.name === 'NotAllowedError') setBlocked(true) })
  }
  useEffect(() => {
    const v = video.current
    v.muted = !remote
    v.srcObject = stream || null
    if (stream) play()
    return () => { v.srcObject = null }
  }, [stream, remote])
  useEffect(() => {
    const v = video.current
    if (remote && v.setSinkId && (speaker || v.sinkId)) {
      v.setSinkId(speaker || '').catch(() => call.set({ warning: 'Could not use that speaker. Check your browser settings.' }))
    }
  }, [remote, speaker])
  return <>
    <video id={id} class={(mirror ? 'mirror ' : '') + (!visible ? 'hidden-video ' : '') + (main ? 'contain' : '')}
      ref={video} playsInline autoPlay muted={!remote} disableRemotePlayback/>
    {blocked && <button class="primary play" onClick={e => { e.stopPropagation(); play() }}>Play audio and video</button>}
  </>
}
function fullscreen(id) {
  const v = document.getElementById(id)
  try {
    if (document.fullscreenElement) return document.exitFullscreen()
    if (v?.requestFullscreen) v.requestFullscreen().catch(() => call.set({ warning: 'Full screen is unavailable.' }))
    else if (v?.querySelector('video')?.webkitEnterFullscreen) v.querySelector('video').webkitEnterFullscreen()
    else call.set({ warning: 'This browser does not support full screen.' })
  } catch { call.set({ warning: 'Full screen is unavailable.' }) }
}

function Preview({ s, open }) {
  const [full, setFull] = useState(false)
  useEffect(() => {
    const changed = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', changed)
    return () => document.removeEventListener('fullscreenchange', changed)
  }, [])
  return <section class="preview" aria-label="Your preview">
    <div id="preview" class={'scene ' + (s.camera ? 'camera-on' : '')}>
      <Stream stream={s.local} mirror={s.options.facing === 'user'} id="local-preview"/>
      <div class="scene-top"><span class="tag">
        {s.camera ? <><span class="dot"/> {formatSize(s.capture)}</> : <><Icon name="VideoOff" size={16}/>{s.busy.video ? 'Starting camera…' : 'Camera off'}</>}
      </span>
      <Button className="glass" label={full ? 'Exit full screen' : 'Full screen'} icon={full ? 'Minimize' : 'Maximize'} size={18} onClick={() => fullscreen('preview')}/></div>
      <div class="scene-bottom">
        <strong>You</strong>
        <div class="device-buttons"><PermissionButtons s={s}/></div>
        <Button className="glass" icon="SlidersHorizontal" label="Device settings" onClick={() => open('settings')}/>
      </div>
    </div>
    <div class="under-preview">
      <button onClick={() => call.loopback()} disabled={!!call.session} class="plain" hidden={!!call.session}><Icon name="MonitorPlay" size={18}/>Test video</button>
      <QualitySelector media={call.media} state={s} compact/>
    </div>
  </section>
}

function Live({ s, open, end }) {
  const [swap, setSwap] = useState(false)
  const otherName = call.session?.host ? s.guest || 'Guest' : 'Host'
  const remoteVideo = s.remoteState.camera || s.remoteState.sharing
  const localVideo = s.camera || s.sharing
  const big = swap ? localVideo : remoteVideo
  const small = swap ? remoteVideo : localVideo
  const active = s.phase === 'live'
  const remote = <Stream stream={s.remote} remote={!s.loop} speaker={s.options.speaker} main={!swap} visible={remoteVideo} id="remote"/>
  const local = <Stream stream={s.local} main={swap} visible={localVideo} mirror={!s.sharing && s.options.facing === 'user'} id="self"/>
  const detail = (s.loop || remoteVideo) && resolution(s.stats?.received)
  return <main class="live">
    <div id="stage" class={'stage scene ' + (big ? 'camera-on' : '')}>
      <div class={swap ? 'mini' : 'big'}>{remote}</div>
      {!s.loop && <div class={swap ? 'big' : 'mini'}>{local}</div>}
      {!big && <span class="absent">{swap ? 'Your camera is off' : s.loop ? 'Starting test…' : 'Camera off'}</span>}
      <div class="scene-top"><button class="tag" onClick={() => open('stats')}><Icon name="ChartNoAxesColumn" size={17}/>
        {active ? detail || 'Call quality' : 'Reconnecting…'}</button>
        <Button className="glass" label="Full screen" icon="Maximize" onClick={() => fullscreen('stage')}/></div>
      {!s.loop && <button class="mini inset-btn" aria-label="Swap videos" onClick={() => setSwap(!swap)}>
        {!small && <Icon name="VideoOff" size={24}/>}
        <span>{swap ? otherName : 'You'}</span>
      </button>}
      {!s.loop && <span class="guest-name">{!s.remoteState.mic && <Icon name="MicOff" size={16}/>}{otherName}</span>}
      <div class="dock">
        {!s.loop && <>
          <PermissionButtons s={s}/>
          {navigator.mediaDevices?.getDisplayMedia && <Button label={s.sharing ? 'Stop sharing' : 'Share screen'}
            icon={s.sharing ? 'ScreenShareOff' : 'ScreenShare'} className={'device wide ' + (s.sharing ? 'active' : '')} onClick={() => call.media.toggle('screen')}/>}
          <div class="chat-item"><Button icon="MessageCircle" className="device" label="Chat" disabled={!s.ready} onClick={() => open('chat')}/>
            {s.unread > 0 && <span class="badge">{s.unread}</span>}</div>
          <Button icon="Ellipsis" className="device" label="More controls" onClick={() => open('more')}/>
        </>}
        {s.loop && <button class="secondary" onClick={() => open('stats')}><Icon name="ChartNoAxesColumn"/> Test results</button>}
        <Button icon="PhoneOff" className="device red" label={s.loop ? 'End test' : 'End call'} onClick={end}/>
      </div>
    </div>
    <div class="under-preview">
      <button class="plain" onClick={() => open('stats')}><Icon name="ChartNoAxesColumn" size={18}/>{s.loop ? 'Local test' : 'Call quality'}
        {s.loop ? detail && ' · ' + detail : s.peerVideo?.width && localVideo ? ' · Other end receives ' + resolution(s.peerVideo) : ''}</button>
      {s.sharing && <button class="plain danger" onClick={() => call.media.disable('screen')}>Stop sharing</button>}
      <QualitySelector media={call.media} state={s} compact/>
    </div>
    {s.adaptNotice && <p role="status">{s.adaptNotice}</p>}
    <Warning>{s.identityWarning || s.warning}</Warning>
  </main>
}

function More({ s, open, close }) {
  const act = action => { close(); action() }
  const snapshot = () => {
    const video = document.getElementById('remote')
    if (!video?.videoWidth || !(s.remoteState.camera || s.remoteState.sharing)) return call.set({ warning: 'No remote video to save.' })
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth; canvas.height = video.videoHeight
    canvas.getContext('2d').drawImage(video, 0, 0)
    const a = document.createElement('a')
    a.href = canvas.toDataURL('image/png'); a.download = 'clarity-snapshot.png'; a.click()
  }
  const pip = async () => {
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture()
      else await document.getElementById('remote').requestPictureInPicture()
    } catch { call.set({ warning: 'Picture-in-picture is unavailable.' }) }
  }
  return <div class="options">
    <button onClick={() => open('stats')}><Icon name="ChartNoAxesColumn"/>Call quality</button>
    <button onClick={() => open('privacy')}><Icon name="ShieldCheck"/>Compare safety code</button>
    <button onClick={() => open('settings')}><Icon name="Settings"/>Devices & quality</button>
    {s.camera && !s.sharing && <button onClick={() => act(() => call.media.change({ camera: '', facing: s.options.facing === 'user' ? 'environment' : 'user' }))}><Icon name="SwitchCamera"/>Flip camera</button>}
    {navigator.mediaDevices?.getDisplayMedia && <button onClick={() => act(() => call.media.toggle('screen'))}><Icon name="ScreenShare"/>{s.sharing ? 'Stop sharing' : 'Share screen'}</button>}
    {document.pictureInPictureEnabled && <button onClick={() => act(pip)}><Icon name="PictureInPicture2"/> Picture-in-picture</button>}
    <button onClick={() => act(snapshot)}><Icon name="Camera"/>Save snapshot</button>
    <p class="small">Ask the other person before saving a picture.</p>
  </div>
}

function Lobby({ s, invite, parse, host, group, cancel, open }) {
  const [input, setInput] = useState('')
  const [name, setName] = useState('')
  const [reply, setReply] = useState('')
  const pending = !['home', 'ended'].includes(s.phase)
  return <div class="actions">
    {s.phase === 'home' && !invite && <>
      <h1>Start a call</h1>
      <p class="lede">Share a private link or join an existing call.</p>
      <button class="primary full new" onClick={() => host()}><Icon name="Video" size={23}/>New video call</button>
      <div class="or">or</div>
      <form class="join" onSubmit={e => { e.preventDefault(); parse(input) }}>
        <label><Icon name="Link2" size={19}/><input type="text" aria-label="Call link" value={input}
          placeholder="Paste a call link" autoComplete="off" spellCheck={false} onInput={e => { setInput(e.target.value); call.set({ error: '' }) }}/></label>
        <button disabled={!input.trim()}>Join</button>
      </form>
      <button class="text-action group" onClick={() => group()}><Icon name="UsersRound" size={20}/>Start a group call</button>
    </>}
    {s.phase === 'home' && invite && <>
      <h1>Join a call</h1>
      <p>Your camera and mic start when you ask. The host must let you in before you connect.</p>
      <form onSubmit={e => { e.preventDefault(); call.join(invite, name) }}>
        <label class="field">Your name (optional)<input value={name} maxLength={40} placeholder="Guest" onInput={e => setName(e.target.value)}/></label>
        <button class="primary full"><Icon name="Video"/> Ask to join</button>
      </form>
      <div class="row between">
        <button class="text-action" onClick={() => {
          call.media.release()
          call.media.touched = { video: true, audio: true }
          call.join(invite, name)
        }}>Join with devices off</button>
        <button class="text-action" onClick={cancel}>Cancel</button>
      </div>
    </>}
    {s.phase === 'waiting' && <>
      <h1>{s.recipient ? 'Invite ' + s.recipient.name : 'Invite someone'}</h1>
      <p>Send this link privately. Keep this page open to admit your guest.</p>
      <ShareLink value={s.invite} recipient={s.recipient}/>
      <p class="expiry">Link expires in <Clock until={s.expires}/></p>
    </>}
    {s.phase === 'admit' && <>
      <h1>{s.guest} wants to join</h1>
      <p>Names are self-chosen. Only admit the person you invited.</p>
      <button class="primary full" onClick={() => call.admit()}>Admit guest</button>
    </>}
    {s.phase === 'asking' && <><h1>Waiting for the host</h1><p>You'll join as soon as the host lets you in.</p></>}
    {['starting','connecting'].includes(s.phase) && <><h1>{s.phase === 'starting' ? 'Getting ready…' : 'Connecting…'}</h1>
      <p>{s.loop ? 'Testing the camera on this device.' : 'Setting up a private connection.'}</p></>}
    {['manual','reply'].includes(s.phase) && <>
      <h1>{s.manual ? 'Pair by code' : 'Send your reply'}</h1>
      <p>{s.manual ? 'Send the code privately. Paste the reply below.' : 'Send the reply to the caller and keep this tab open.'}</p>
      <ShareLink code value={s.manual || s.manualReply}/>
      {s.manual && <><label class="field">Reply code<input placeholder="Paste R2 code" value={reply} onInput={e => setReply(e.target.value)}/></label>
        <button class="primary full" onClick={() => call.reply(reply)}>Connect</button></>}
    </>}
    {s.phase === 'ended' && <>
      <h1>{s.failed ? 'Unable to connect' : 'Call ended'}</h1>
      <p>{s.note}</p><button class="primary full" onClick={cancel}>Back to calls</button>
      {s.rejoin && <button class="secondary full" onClick={() => host(s.rejoin)}>Call {s.rejoin.name || s.rejoin.phoneDisplay || 'them'} again</button>}
      {s.failed && <button class="text-action" onClick={() => open('settings')}>Devices & pairing codes</button>}
    </>}
    {pending && <button class="text-action danger" onClick={cancel}><Icon name="PhoneOff" size={18}/>{s.phase === 'admit' ? 'Decline and close link' : 'Cancel call'}</button>}
    <Warning>{s.error || s.warning}</Warning>
  </div>
}

function App() {
  const [s, set] = useState(call.state)
  const [tab, setTab] = useState('Calls')
  const [invite, setInvite] = useState(null)
  const [modal, setModal] = useState('')
  const [room, setRoom] = useState('')
  const live = ['live','reconnecting'].includes(s.phase)
  const close = () => setModal('')
  function group(old) {
    setRoom('https://meet.jit.si/' + (old || 'clarity-' + token(16)))
    setModal('group')
  }
  function parse(text) {
    try {
      const parsed = parseInvite(text, call.base)
      call.set({ error: '' })
      if (parsed.group) { setRoom(parsed.group); setModal('group') }
      else setInvite(parsed)
    } catch (err) { call.set({ error: err.message }) }
  }
  const returnTo = useRef('Calls')
  function cancel() {
    close()
    setInvite(null)
    setTab(returnTo.current)
    call.finish()
  }
  function host(person, from = 'Calls') {
    returnTo.current = from
    setTab('Calls')
    setInvite(null)
    call.host(person)
  }
  useEffect(() => {
    call.onChange = set
    const incoming = () => {
      if (!location.hash.startsWith('#call=')) return
      const full = location.href
      history.replaceState(null, '', location.pathname)
      if (call.session) return call.set({ warning: 'Finish this call before opening another invite.' })
      cancel()
      parse(full)
    }
    const pageEnd = () => cancel()
    incoming()
    addEventListener('pagehide', pageEnd)
    addEventListener('hashchange', incoming)
    return () => {
      removeEventListener('pagehide', pageEnd)
      removeEventListener('hashchange', incoming)
      call.finish()
    }
  }, [])
  useEffect(() => {
    if (s.phase !== 'home') setTab('Calls')
    if (['ended', 'admit'].includes(s.phase)) close()
    document.title = s.phase === 'admit' ? 'Guest waiting · Clarity' : live ? 'In call · Clarity' : 'Clarity · Video calls'
  }, [s.phase])
  function navigate(page) {
    if (page !== tab || s.phase === 'ended' || invite) { cancel(); setTab(page) }
  }
  const common = { s, call, close, open: setModal }
  return <div class={'app ' + (live ? 'in-call' : '')}>
    <Header s={s} tab={tab} nav={navigate} open={setModal}/>
    {tab === 'Contacts' && !call.session ? <Contacts call={p => host(p, 'Contacts')} group={group}/> :
      tab === 'Messages' && !call.session ? <Messages call={p => host(p, 'Messages')}/> : live ?
      <Live s={s} open={setModal} end={cancel}/> :
      <main class="home">
        <div class="lobby">
          <Lobby {...common} invite={invite} parse={parse} host={host} group={group} cancel={cancel}/>
          <Preview s={s} open={setModal}/>
        </div>
        <button class="security" onClick={() => setModal('privacy')}>
          <Icon name="ShieldCheck" size={19}/>1-on-1 calls are end-to-end encrypted
        </button>
      </main>}
    {modal && <Modal key={modal} title={modalTitles[modal]} close={close}>
      {modal === 'settings' && <Settings {...common}/>}
      {modal === 'privacy' && <Privacy safety={s.safety} sec={s.sec} identityWarning={s.identityWarning}
        canMark={!!call.session?.contactId} onCodesMatch={() => call.confirmCodes()} onMarkVerified={() => call.markVerified()}/>}
      {modal === 'group' && <Group url={room} leave={() => { call.media.release(); close() }}/>}
      {modal === 'help' && <Help/>}
      {modal === 'stats' && <Stats {...common}/>}
      {modal === 'more' && <More {...common}/>}
      {modal === 'chat' && <Chat {...common}/>}
    </Modal>}
  </div>
}
render(<App/>, document.getElementById('root'))
