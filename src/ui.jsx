import { h } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import {
  Video, VideoOff, Mic, MicOff, Settings, CircleQuestionMark, LockKeyhole, UsersRound, UserRoundPlus,
  Link2, ChevronDown, X, Copy, Check, Share2, PhoneOff, Maximize, Minimize, ScreenShare, ScreenShareOff,
  ChartNoAxesColumn, ShieldCheck, Ellipsis, Camera, PictureInPicture2, MessageCircle, Send, Star, Search,
  Download, ExternalLink, Mail, SlidersHorizontal,
  SwitchCamera, BookUser, MonitorPlay, CircleAlert, Phone, Hash, BellOff, RefreshCw
} from 'lucide'

const icons = { Video, VideoOff, Mic, MicOff, Settings, CircleQuestionMark, LockKeyhole, UsersRound,
  UserRoundPlus, Link2, ChevronDown, X, Copy, Check, Share2, PhoneOff, Maximize, Minimize, ScreenShare,
  ScreenShareOff, ChartNoAxesColumn, ShieldCheck, Ellipsis, Camera, PictureInPicture2, MessageCircle,
  Send, Star, Search, Download, ExternalLink, Mail,
  SlidersHorizontal, SwitchCamera, BookUser, MonitorPlay, CircleAlert, Phone, Hash, BellOff, RefreshCw }

export function Icon({ name, size = 20 }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">{icons[name].map(([tag, props]) => h(tag, props))}</svg>
}
export function Button({ icon, label, size, className = '', ...props }) {
  return <button type="button" class={'icon ' + className} aria-label={label} title={label} {...props}>
    <Icon name={icon} size={size}/>
  </button>
}
export function Modal({ title, close, children }) {
  const dialog = useRef()
  useEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => el.close()
  }, [])
  return <dialog ref={dialog} aria-labelledby="modal-title" onCancel={close} onClick={e => {
    if (e.target === dialog.current) close()
  }}>
    <section>
      <header class="modal-heading">
        <h2 id="modal-title">{title}</h2>
        <Button icon="X" label="Close" onClick={close}/>
      </header>
      {children}
    </section>
  </dialog>
}

export function ShareLink({ value, recipient, code = false }) {
  const input = useRef()
  const [result, setResult] = useState('')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setResult('Copied')
      setTimeout(() => setResult(''), 3000)
    } catch {
      input.current.focus()
      input.current.select()
      setResult('Select and copy the highlighted text.')
    }
  }
  const share = async () => {
    try { await navigator.share({ title: 'Clarity video call', url: value }) }
    catch (err) { if (err.name !== 'AbortError') await copy() }
  }
  return <>
    <input aria-label={code ? 'Pairing code' : 'Invitation link'} class="invite-link" ref={input}
      readOnly value={value} onClick={e => e.currentTarget.select()}/>
    <div class="row stretch">
      <button class="primary" onClick={copy}><Icon name={result === 'Copied' ? 'Check' : 'Copy'}/>
        {result === 'Copied' ? result : code ? 'Copy code' : 'Copy link'}</button>
      {!code && navigator.share && <button class="secondary" onClick={share}><Icon name="Share2"/> Share</button>}
    </div>
    {result && result !== 'Copied' && <p role="status">{result}</p>}
    {recipient && <div class="row wrap">
      {recipient.phone && <a href={'sms:' + recipient.phone.replace(/[^\d+]/g, '') + '?body=' + encodeURIComponent(value)}>
        <Icon name="MessageCircle" size={18}/> Text {recipient.name}</a>}
      {recipient.email && <a href={'mailto:' + encodeURIComponent(recipient.email) + '?body=' + encodeURIComponent(value)}>
        <Icon name="Mail" size={18}/> Email link</a>}
    </div>}
  </>
}

export function download(data, name) {
  const a = document.createElement('a')
  a.download = 'clarity-' + name + '.json'
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
export function Warning({ children }) {
  return children ? <div role="alert" class="warning"><Icon name="CircleAlert" size={18}/><span>{children}</span></div> : null
}
export function Group({ url, leave }) {
  return <>
    <p>Group calls open in Jitsi Meet. The host needs to sign in there. Guests can join by link.</p>
    <div class="notice"><Icon name="ShieldCheck"/><span>Jitsi manages group privacy. End-to-end encryption is optional on supported devices. Check it in Jitsi before sharing anything sensitive.</span></div>
    <ShareLink value={url}/>
    <a class="full secondary" href={url} target="_blank" rel="noreferrer noopener" onClick={leave}>Open Jitsi Meet <Icon name="ExternalLink" size={17}/></a>
  </>
}
export function Privacy({ safety, sec, identityWarning, canMark, onCodesMatch, onMarkVerified }) {
  return <>
    {safety && <div class="verify"><strong>Call safety code</strong><output>{safety}</output>
      Compare this code through a trusted second channel. If it differs, hang up.</div>}
    {identityWarning && <Warning>{identityWarning}</Warning>}
    {safety && sec !== 'verified' && onCodesMatch && <button class="primary full" onClick={onCodesMatch}>Codes match</button>}
    {safety && canMark && onMarkVerified && <button class="secondary full" onClick={onMarkVerified}>Mark verified for this contact</button>}
    {safety && sec === 'verified' && <p class="small">You confirmed the safety codes match for this call.</p>}
    <h3>One person at a time</h3>
    <p>Send the full link privately. Anyone with it can ask to join, and names are self-chosen. The host approves one guest. Unused links expire after 10 minutes.</p>
    <h3>What stays private</h3>
    <p>Clarity encrypts the call setup with the secret after # in your link. WebRTC encrypts your voice, video, screen and chat between the two browsers. Clarity does not record calls. The other person can still capture them.</p>
    <h3>What others can see</h3>
    <p>The site and connection services can see network information such as IP addresses and timing. A direct call can reveal your IP to the other person. Your messaging app can read a link you send through it.</p>
    <p>Contacts stay in this browser, readable by anyone using this profile. Password protection applies to exported backups. Jitsi groups use separate privacy settings.</p>
  </>
}
export function Help() {
  return <>
    <h3>How do I call someone?</h3>
    <p>Choose New video call, then copy or share your link. Keep this tab open and admit your guest when they arrive. A saved contact won’t ring automatically.</p>
    <h3>Camera or microphone blocked?</h3>
    <p>Open the full link in Chrome or Safari outside Snapchat or Instagram. Allow camera and microphone in the site settings, then tap the device buttons to try again. You can also call with your camera off.</p>
    <h3>How do I get the clearest video?</h3>
    <p>Use good lighting and stable Wi-Fi at both ends. Pick 4K at 30 fps for detail or 60 fps for motion. Check Call quality to see what reached the other browser. If video freezes, use Auto or drop one level.</p>
    <h3>Adding Clarity to your phone</h3>
    <p>Open the home page without a call link. Choose Add to Home Screen from Chrome’s menu or Safari’s Share button.</p>
  </>
}
