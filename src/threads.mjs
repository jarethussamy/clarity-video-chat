// Clarity on-device message threads — local only, keyed by contact id.
//
// These are the user's saved on-device threads (Settings calls them
// "Saved messages" when a Matrix account syncs them later). Until then:
//   - Everything lives in localStorage under 'clarity-threads-v1'.
//   - Outgoing messages go queued -> sent (saved on this device) or
//     queued -> failed (storage refused) with retry. There is NO
//     delivered/read state for local threads and none is ever faked.
//   - The in-call "This call only" chat is a different surface entirely
//     (call.mjs state) and is never copied into these threads.
//   - The store is independent of call state: hanging up cannot touch a
//     thread's draft, scroll position or history.

import { token } from './crypto.mjs'

export const THREADS_KEY = 'clarity-threads-v1'
export const PAGE_SIZE = 50
export const REACTION_SET = ['👍', '❤️', '😂', '😮', '🙏']
export const MESSAGE_STATES = ['queued', 'sent', 'failed']

function emptyThread() {
  return { messages: [], draft: '', scroll: 0, unread: 0, muted: false, blocked: false }
}

export function loadThreads(storage) {
  try {
    const data = JSON.parse(storage.getItem(THREADS_KEY) || '{}')
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {}
  } catch { return {} }
}

function save(storage, data) {
  storage.setItem(THREADS_KEY, JSON.stringify(data))
}

function update(storage, contactId, fn) {
  const data = loadThreads(storage)
  const thread = { ...emptyThread(), ...(data[contactId] || {}) }
  const result = fn(thread)
  data[contactId] = thread
  save(storage, data)
  return result === undefined ? thread : result
}

export function getThread(storage, contactId) {
  const data = loadThreads(storage)
  return { ...emptyThread(), ...(data[contactId] || {}) }
}

export function setDraft(storage, contactId, draft) {
  return update(storage, contactId, t => { t.draft = String(draft ?? '').slice(0, 5000) })
}
export function setScroll(storage, contactId, pos) {
  return update(storage, contactId, t => { t.scroll = Math.max(0, Math.floor(pos) || 0) })
}
export function setMuted(storage, contactId, muted) {
  return update(storage, contactId, t => { t.muted = !!muted })
}
export function setBlocked(storage, contactId, blocked) {
  return update(storage, contactId, t => { t.blocked = !!blocked })
}
export function markRead(storage, contactId) {
  return update(storage, contactId, t => { t.unread = 0 })
}

/**
 * Append a message. Outgoing messages start 'queued'; if the storage
 * write fails the message is kept with state 'failed' (best effort) so
 * the user can retry instead of losing the text.
 */
export function addMessage(storage, contactId, { text, mine = true, replyTo = null, ts = Date.now() } = {}) {
  const msg = {
    id: token(10), mine: !!mine, text: String(text ?? '').slice(0, 5000),
    ts, state: mine ? 'queued' : null, replyTo: replyTo || null, reactions: []
  }
  const data = loadThreads(storage)
  const thread = { ...emptyThread(), ...(data[contactId] || {}) }
  thread.messages = [...thread.messages, msg]
  if (!mine) thread.unread += 1
  data[contactId] = thread
  try {
    save(storage, data)
  } catch {
    if (msg.mine) {
      msg.state = 'failed'
      try { save(storage, data) } catch { /* storage fully unavailable */ }
    }
  }
  return msg
}

export function setMessageState(storage, contactId, msgId, state) {
  if (!MESSAGE_STATES.includes(state)) throw Error('Unknown message state.')
  return update(storage, contactId, t => {
    const msg = t.messages.find(m => m.id === msgId)
    if (msg) msg.state = state
    return msg || null
  })
}

/** Retry a failed message: failed -> queued (caller then marks sent). */
export function retryMessage(storage, contactId, msgId) {
  return setMessageState(storage, contactId, msgId, 'queued')
}

export function toggleReaction(storage, contactId, msgId, emoji) {
  if (!REACTION_SET.includes(emoji)) throw Error('Unknown reaction.')
  return update(storage, contactId, t => {
    const msg = t.messages.find(m => m.id === msgId)
    if (!msg) return null
    msg.reactions = msg.reactions.includes(emoji)
      ? msg.reactions.filter(e => e !== emoji)
      : [...msg.reactions, emoji]
    return msg
  })
}

/** Last `shown` messages plus whether earlier ones remain. */
export function pageMessages(thread, shown = PAGE_SIZE) {
  const all = thread?.messages || []
  const count = Math.max(0, Math.min(shown, all.length))
  return { messages: all.slice(all.length - count), hasMore: all.length > count, total: all.length }
}

export function lastMessage(thread) {
  const all = thread?.messages || []
  return all.length ? all[all.length - 1] : null
}

/** Unread total for the tab badge; muted threads don't raise the badge. */
export function unreadTotal(data) {
  return Object.values(data || {}).reduce((n, t) => n + (t.muted ? 0 : t.unread || 0), 0)
}

/** Local full-text search across every thread, newest first. */
export function searchMessages(storage, query) {
  const q = String(query ?? '').trim().toLowerCase()
  if (!q) return []
  const data = loadThreads(storage)
  const hits = []
  for (const [contactId, thread] of Object.entries(data)) {
    for (const message of thread.messages || []) {
      if (message.text.toLowerCase().includes(q)) hits.push({ contactId, message })
    }
  }
  return hits.sort((a, b) => b.message.ts - a.message.ts)
}
