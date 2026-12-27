import { useEffect, useRef, useState } from 'preact/hooks'
import { Icon, Button, Warning } from './ui.jsx'
import { readContacts, labelFor } from './contacts-store.mjs'
import {
  loadThreads, getThread, setDraft, setScroll, addMessage, setMessageState,
  retryMessage, toggleReaction, pageMessages, lastMessage, markRead,
  setMuted, setBlocked, searchMessages, REACTION_SET, PAGE_SIZE
} from './threads.mjs'

// On-device saved threads. Local only: sending saves the message on this
// device (queued -> sent) or marks it failed with retry. Nothing here is
// delivered anywhere, and no delivered/read state exists or is faked.
// The store (src/threads.mjs) is independent of call state, so hanging up
// returns to the same thread with draft and scroll position intact.
export function Messages({ call }) {
  const [contacts] = useState(readContacts)
  const [tick, setTick] = useState(0)
  const [selected, setSelected] = useState(null)
  const [shown, setShown] = useState(PAGE_SIZE)
  const [query, setQuery] = useState('')
  const [replyTo, setReplyTo] = useState(null)
  const logRef = useRef()
  const bump = () => setTick(t => t + 1)
  void tick

  const data = loadThreads(localStorage)
  const contactOf = id => contacts?.find(c => c.id === id)
  const thread = selected ? getThread(localStorage, selected) : null
  const contact = selected ? contactOf(selected) : null
  const blocked = !!(thread?.blocked || contact?.blocked)

  useEffect(() => {
    if (!selected) return
    markRead(localStorage, selected)
    setShown(PAGE_SIZE)
    setReplyTo(null)
    // Restore the saved scroll position (0 = start at the latest message).
    requestAnimationFrame(() => {
      const el = logRef.current
      if (!el) return
      const t = getThread(localStorage, selected)
      el.scrollTop = t.scroll > 0 ? t.scroll : el.scrollHeight
    })
  }, [selected])

  if (!contacts) return <main class="people"><Warning>Messages are unavailable. Check browser storage permissions.</Warning></main>

  function send(e) {
    e.preventDefault()
    const text = thread.draft.trim()
    if (!text || blocked) return
    const msg = addMessage(localStorage, selected, { text, replyTo: replyTo?.id || null })
    setDraft(localStorage, selected, '')
    setReplyTo(null)
    bump()
    requestAnimationFrame(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight })
    if (msg.state === 'queued') {
      setTimeout(() => { setMessageState(localStorage, selected, msg.id, 'sent'); bump() }, 350)
    }
  }
  function retry(id) {
    retryMessage(localStorage, selected, id)
    bump()
    setTimeout(() => { setMessageState(localStorage, selected, id, 'sent'); bump() }, 350)
  }
  function openThread(id) { setSelected(id) }

  if (!selected) {
    const hits = query.trim() ? searchMessages(localStorage, query) : []
    const rows = contacts
      .map(c => ({ c, t: data[c.id], last: lastMessage(data[c.id]) }))
      .sort((a, b) => (b.last?.ts || 0) - (a.last?.ts || 0) || labelFor(a.c).localeCompare(labelFor(b.c)))
    return <main class="people thread-list">
      <div class="row between"><h1>Messages</h1></div>
      <p>Saved on this device only. Messages here are not sent anywhere yet — they are your on-device threads for each contact.</p>
      <label class="search"><Icon name="Search"/><input type="search" value={query} onInput={e => setQuery(e.target.value)}
        placeholder="Search messages" aria-label="Search messages"/></label>
      {query.trim() ? <>
        {!hits.length && <p>No messages match “{query}”.</p>}
        {hits.map(({ contactId, message }) => <div class="person" key={contactId + message.id}>
          <button class="name" onClick={() => openThread(contactId)}>
            <span class="avatar">{(labelFor(contactOf(contactId) || {}).replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?')}</span>
            <span>{labelFor(contactOf(contactId) || {})}<br/><span class="small">{message.text.slice(0, 80)}</span></span>
          </button>
        </div>)}
      </> : <>
        {!rows.length && <div class="no-contacts"><Icon name="MessageCircle" size={36}/><h3>No contacts yet</h3>
          <p>Add someone in Contacts first, then start a thread here.</p></div>}
        {rows.map(({ c, t, last }) => <div class="person" key={c.id}>
          <button class="name" onClick={() => openThread(c.id)}>
            <span class="avatar">{labelFor(c).replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'}</span>
            <span>{labelFor(c)}{t?.muted && <span class="chip">Muted</span>}{c.blocked && <span class="chip">Blocked</span>}<br/>
              <span class="small">{last ? last.text.slice(0, 80) : 'No messages yet'}</span></span>
          </button>
          {!!t?.unread && !t.muted && <span class="badge">{t.unread}</span>}
          <Button icon="Video" label={'Call ' + labelFor(c)} className="soft" onClick={() => call(c)}/>
        </div>)}
      </>}
    </main>
  }

  const page = pageMessages(thread, shown)
  const quoted = id => thread.messages.find(m => m.id === id)
  return <main class="people">
    <div class="row between">
      <button class="text-action" onClick={() => setSelected(null)}>← All messages</button>
      <div class="row">
        <Button icon="Phone" label={'Voice call ' + labelFor(contact || {})} className="soft" onClick={() => contact && call(contact)}/>
        <Button icon="Video" label={'Video call ' + labelFor(contact || {})} className="soft" onClick={() => contact && call(contact)}/>
        <Button icon={thread.muted ? 'BellOff' : 'BellOff'} label={thread.muted ? 'Unmute thread' : 'Mute thread'} className="soft"
          onClick={() => { setMuted(localStorage, selected, !thread.muted); bump() }}/>
      </div>
    </div>
    <h2>{labelFor(contact || {})}</h2>
    {blocked && <div class="notice"><Icon name="ShieldCheck"/><span>You blocked this contact on this device. You can read the thread, but sending is off.</span>
      <button class="text-action" onClick={() => { setBlocked(localStorage, selected, false); bump() }}>Unblock</button></div>}
    {page.hasMore && <button class="secondary full" onClick={() => setShown(shown + PAGE_SIZE)}>Show earlier messages</button>}
    <div class="thread-log" ref={logRef} role="log" aria-label={'Messages with ' + labelFor(contact || {})}
      onScroll={e => setScroll(localStorage, selected, e.currentTarget.scrollTop)}>
      {page.messages.map(m => <div class={'msg' + (m.mine ? ' mine' : '')} key={m.id}>
        {m.replyTo && quoted(m.replyTo) && <div class="quote">{quoted(m.replyTo).text.slice(0, 120)}</div>}
        <div>{m.text}</div>
        <div class="reactions">
          {REACTION_SET.map(e => <button key={e} aria-pressed={m.reactions.includes(e)}
            className={m.reactions.includes(e) ? 'on' : ''} onClick={() => { toggleReaction(localStorage, selected, m.id, e); bump() }}>{e}</button>)}
          <button onClick={() => setReplyTo(m)}>Reply</button>
        </div>
        {m.mine && <div class="state">{m.state === 'queued' ? 'Queued…' : m.state === 'failed'
          ? <>Failed to save <button class="text-action" onClick={() => retry(m.id)}>Retry</button></>
          : 'Saved on this device'}</div>}
      </div>)}
      {!page.messages.length && <p>No messages yet. Say hello — it stays on this device.</p>}
    </div>
    {replyTo && <p class="small">Replying to: {replyTo.text.slice(0, 80)} <button class="text-action" onClick={() => setReplyTo(null)}>Cancel</button></p>}
    <form class="row" onSubmit={send}>
      <input type="text" maxLength="1000" placeholder={blocked ? 'Blocked on this device' : 'Type a message'} aria-label="Message"
        disabled={blocked} value={thread.draft}
        onInput={e => { setDraft(localStorage, selected, e.target.value); bump() }}/>
      <button class="primary" aria-label="Send message" disabled={!thread.draft.trim() || blocked}><Icon name="Send"/></button>
    </form>
    {!blocked && <button class="text-action danger" onClick={() => { setBlocked(localStorage, selected, true); bump() }}>Block on this device</button>}
  </main>
}
