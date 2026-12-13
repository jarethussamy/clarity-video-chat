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
const quality = (p, profile) => set(p, 'select[aria-label="Video quality"]',profile,'change')
const reset = async p => {
  await new Promise(resolve => { p.onload=resolve; p.src='/peer.html' })
  await wait(() => button(p,'New video call'),'launch')
}
const ended = p => p.contentWindow.tracks.every(t=>t.readyState==='ended')
const frame = p => {
  const v = find(p,'#remote')
  return [v.videoWidth,v.videoHeight]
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
    const q = mode === 'run' ? 'u30' : mode === 'qhd' ? 'q30' : 'hd'
    const audio = mode === 'fallback'
    quality(a,q);quality(b,'hd')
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
    if (mode === 'manual') {
      for (const p of [a,b]) {
        await click(p,'Settings')
        const details = [...p.contentDocument.querySelectorAll('details')].find(d => d.innerText.includes('Pair with codes'))
        details.open=true
      }
      await click(a,'Create pairing code')
      await wait(()=>find(a,'.invite-link'),'offer')
      set(b,'textarea',find(a,'.invite-link').value)
      await click(b,'Create reply')
      await wait(()=>find(b,'.invite-link'),'reply')
      set(a,'input[placeholder="Paste R2 code"]',find(b,'.invite-link').value)
      await click(a,'Connect')
    } else {
      await click(a,'New video call')
      await wait(()=>find(a,'.invite-link'),'link')
      const link = find(a,'.invite-link').value
      const secret = link.split('.').pop()
      b.src=link
      await wait(()=>find(b,'input[placeholder="Guest"]'),'invite')
      check(!b.contentWindow.location.hash,'Fragment remained in URL')
      set(b,'input[placeholder="Guest"]','Local tester')
      await click(b,'Ask to join')
      await wait(()=>button(a,'Admit guest'),'lobby entry')
      check(!a.contentWindow.rtc.length && !b.contentWindow.rtc.length,'Peer opened before approval')
      text('PASS · One link and no connection before admission')
      await click(a,'Admit guest')
      await wait(()=>button(b,'End call') && button(a,'End call'),'WebRTC connection')
      const bodies = [...a.contentWindow.apiBodies,...b.contentWindow.apiBodies].join('\n')
      check(![secret, 'Local tester', 'fingerprint:', 'candidate:', 'v=0'].some(s=>bodies.includes(s)), 'Private data in signaling')
      text('PASS · No link key, name or plain SDP in room requests')
      await wait(()=>a.contentWindow.apiBodies.some(body=>body.includes('"close"')),'room disposal')
    }
    await wait(()=>button(b,'End call') && button(a,'End call'),'both participants')
    if (!audio) {
      await wait(()=>frame(a)[0] && frame(b)[0],'decoded frames',300)
      text('Decoded at host ' + frame(a).join(' × ') + ', guest ' + frame(b).join(' × '))
    }
    const codes = []
    for (const p of [a,b]) {
      await click(p,'Encrypted')
      await wait(()=>find(p,'output'),'code')
      codes.push(find(p,'output').innerText)
      await click(p,'Close')
    }
    check(codes[0].length>5 && codes[0]===codes[1],'Codes differ')
    text('PASS · Matching DTLS verification codes')
    await click(a,'Chat');await click(b,'Chat')
    set(a,'input[aria-label="Message"]','Test message')
    await click(a,'Send message')
    await wait(()=>find(b,'.messages')?.innerText.includes('Test message'),'chat')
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
      await click(a,'More controls');await click(a,'Call quality')
      text(find(a,'.metrics').innerText.replaceAll('\n',' '))
      await click(a,'Close')
      await click(a,'Turn off camera')
      await click(a,'Turn on camera')
    }
    await click(a,'Mute');await click(a,'Turn on microphone')
    await click(a,'End call')
    await wait(()=>ended(a)&&ended(b),'camera and mic shutdown')
    check(!find(b,'#remote'),'Remote still active')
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
