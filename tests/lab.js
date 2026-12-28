const [a,b] = document.querySelectorAll('iframe')
const text = t => document.querySelector('#results').textContent += t + '\n'
const find = (p, sel) => p.contentDocument.querySelector(sel)
const button = (p, name) => [...p.contentDocument.querySelectorAll('button')].find(btn =>
  !btn.disabled && (btn.getAttribute('aria-label') === name || btn.innerText.trim().startsWith(name)))
const delay = n => new Promise(resolve => setTimeout(resolve,n))
const check = (ok, desc) => { if (!ok) throw Error(desc) }
const wait = async (f, name, n=200) => {
  for (let i=0;i<n;i++) {
    if (a.contentWindow.testError || b.contentWindow.testError) throw Error(a.contentWindow.testError || b.contentWindow.testError)
    if (f()) return
    await delay(100)
  }
  throw Error('Timed out waiting for ' + name)
}
const click = async (p,name) => {
  await wait(() => button(p,name),name)
  button(p,name).click()
  await delay(130)
}
const set = (p,sel,value,event='input') => {
  const el = find(p,sel)
  check(el,sel)
  el.value=value
  el.dispatchEvent(new Event(event,{bubbles:true}))
}
// The shipped app picks quality by mode name in a select labelled
// "Quality mode" (Clarity 3.2's ladder derives rungs from the mode).
const quality = (p, modeLabel) => {
  const el = find(p, 'select[aria-label="Quality mode"]')
  check(el, 'Quality mode select')
  const opt = [...el.options].find(o => o.textContent.trim().startsWith(modeLabel))
  check(opt, 'Quality mode option ' + modeLabel)
  el.value = opt.value
  el.dispatchEvent(new Event('change', { bubbles: true }))
}
// The host's share link lives in a readonly field or a text node; find it
// by its fragment instead of a class name (classes changed across rounds).
const findLink = p => {
  for (const el of p.contentDocument.querySelectorAll('input, textarea')) {
    if (el.value && el.value.includes('#')) return el.value
  }
  const m = p.contentDocument.body.innerText.match(/https?:\/\/[^\s"'<]+#[^\s"'<]+/)
  return m ? m[0] : null
}
const guestNameInput = p =>
  find(p, 'input[placeholder="Your name"]') ||
  find(p, 'input[autocomplete="name"]') ||
  find(p, 'input[type="text"]')
const setGuestName = (p, value) => {
  const el = guestNameInput(p)
  check(el, 'guest name input')
  el.focus()
  el.value = value
  el.dispatchEvent(new Event('input', { bubbles: true }))
}
// Safety codes render as grouped digits inside the More -> Safety code
// sheet; extract the group rather than depending on an element type.
const extractCode = p => {
  const t = p.contentDocument.body.innerText
  const m = t.match(/Safety code[^0-9]*((?:\d{3,4}[\s-]?){2,}\d{2,4})/) ||
            t.match(/((?:\d{4}[\s-]?){3,}\d{2,4})/)
  return m ? m[1].replace(/[\s-]+/g, ' ').trim() : null
}
const reset = async p => {
  await new Promise(resolve => { p.onload=resolve; p.src='/peer.html' })
  await wait(() => button(p,'New video call'),'launch')
}
const ended = p => p.contentWindow.tracks.every(t=>t.readyState==='ended')
const frame = p => {
  // The remote picture is the unmuted <video> (the local preview is muted).
  const v = [...p.contentDocument.querySelectorAll('video')].find(el => !el.muted) ||
            p.contentDocument.querySelector('video')
  check(v, 'remote video element')
  return [v.videoWidth, v.videoHeight]
}
const stats = async p => {
  const report = await p.contentWindow.rtc[0].getStats()
  const v = [...report.values()].find(x=>x.kind==='video' && x.type==='outbound-rtp' && x.framesEncoded)
  return v ? [report.get(v.codecId)?.mimeType, v.frameWidth, v.frameHeight, v.framesPerSecond, v.qualityLimitationReason, v.framesEncoded] : null
}
async function run(mode) {
  document.querySelector('#results').textContent=''
  const all = [...document.querySelectorAll('aside button')]
  all.forEach(btn => btn.disabled=true)
  try {
    await Promise.all([reset(a),reset(b)])
    check([a,b].every(p=>p.contentDocument.documentElement.scrollWidth <= p.contentWindow.innerWidth),'Phone overflow')
    check([a,b].every(p=>!p.contentWindow.tracks.length),'Unexpected capture on page load')
    text('PASS · Mobile layout and no capture on load')
    const audio = mode === 'fallback'
    quality(a, 'High quality'); quality(b, 'Auto')
    a.contentWindow.failDevices = audio
    b.contentWindow.failDevices = audio
    if (mode === 'loop') {
      await click(a,'Test video'); await click(a,'Test results')
      await wait(()=>find(a,'.metrics')?.innerText.includes('Mbps'),'loopback stats')
      text(find(a,'.metrics').innerText.replaceAll('\n',' '))
      await click(a,'Close');await click(a,'End test')
      await wait(()=>ended(a),'loopback teardown')
      return text('PASS · Video test and cleanup')
    }
    // (The old 'manual' pairing-codes mode was removed: the app deleted
    // code pairing in the private-calls rebuild — links are the only
    // guest path, so there is nothing left for that mode to exercise.)
    {
      await click(a,'New video call')
      await wait(()=>findLink(a),'link')
      const link = findLink(a)
      const secret = link.split('#').pop().split('.').pop()
      b.src=link
      await wait(()=>guestNameInput(b),'invite')
      check(!b.contentWindow.location.hash,'Fragment remained in URL')
      setGuestName(b,'Local tester')
      await click(b,'Ask to join')
      await wait(()=>button(a,'Approve'),'lobby entry')
      check(!a.contentWindow.rtc.length && !b.contentWindow.rtc.length,'Peer opened before approval')
      text('PASS · One link and no connection before admission')
      await click(a,'Approve')
      await wait(()=>button(b,'End call') && button(a,'End call'),'WebRTC connection')
      const bodies = [...a.contentWindow.apiBodies,...b.contentWindow.apiBodies].join('\n')
      check(![secret, 'Local tester', 'fingerprint:', 'candidate:', 'v=0'].some(s=>bodies.includes(s)), 'Private data in signaling')
      const urls = [...a.contentWindow.apiRequests,...b.contentWindow.apiRequests].map(r=>r.url).join('\n')
      check(!urls.includes(secret) && !urls.includes('token='), 'Credential or secret in a signaling URL')
      text('PASS · No link key, name or plain SDP in room requests, no tokens in URLs')
    }
    await wait(()=>button(b,'End call') && button(a,'End call'),'both participants')
    if (!audio) {
      await wait(()=>frame(a)[0] && frame(b)[0],'decoded frames',300)
      text('Decoded at host ' + frame(a).join(' × ') + ', guest ' + frame(b).join(' × '))
    }
    const codes = []
    for (const p of [a,b]) {
      await click(p,'More')
      await click(p,'Safety code')
      await wait(()=>extractCode(p),'code')
      codes.push(extractCode(p))
      await click(p,'Close')
    }
    check(codes[0] && codes[0].length>5 && codes[0]===codes[1],'Codes differ')
    text('PASS · Matching DTLS verification codes')
    await click(a,'Chat');await click(b,'Chat')
    set(a,'input[aria-label="Chat message"]','Test message')
    if (button(a,'Send')) { await click(a,'Send') } else {
      find(a,'input[aria-label="Chat message"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))
      await delay(200)
    }
    await wait(()=>find(b,'.chatlog')?.innerText.includes('Test message'),'chat')
    await click(a,'Close');await click(b,'Close')
    text('PASS · Encrypted chat')
    if (!audio) {
      const sizes = new Set()
      let max = 0
      for (let i=0;i<8;i++) {
        const [w,h] = frame(b)
        sizes.add(w+'×'+h)
        const tx = await stats(a)
        if (tx?.[3]) max=Math.max(max,tx[3])
        await delay(750)
      }
      text('Receiver sizes ' + [...sizes].join(', ') + ' · peak sample ' + max + ' fps')
      text('Sender · '+ (await stats(a))?.join(' / ') + ' frames')
      await click(a,'More');await click(a,'Call quality')
      text(find(a,'.metrics').innerText.replaceAll('\n',' '))
      await click(a,'Close')
      await click(a,'Turn off camera')
      await click(a,'Turn on camera')
    }
    await click(a,'Mute');await click(a,'Turn on microphone')
    await click(a,'End call')
    await wait(()=>ended(a)&&ended(b),'camera and mic shutdown')
    check(![...b.contentDocument.querySelectorAll('video')].some(v=>!v.muted && v.videoWidth>0),'Remote still active')
    text('PASS · Device toggles and hang-up stop both clients')
  } catch(err) {
    text('FAIL · '+err.message)
    for (const page of [a,b]) {
      for (const pc of page.contentWindow.rtc) {
        const count = desc => desc?.sdp.match(/^a=candidate:/gm)?.length || 0
        text([pc.signalingState,pc.iceGatheringState,pc.iceConnectionState,'local candidates '+count(pc.localDescription),'remote candidates '+count(pc.remoteDescription)].join(' · '))
      }
      text('Requests · ' + page.contentWindow.apiBodies.map(row=>JSON.parse(row).action).join(' '))
    }
  }
  finally { all.forEach(btn=>btn.disabled=false) }
}
document.querySelectorAll('aside button').forEach(btn=>btn.onclick=()=>run(btn.id))
