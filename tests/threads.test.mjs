import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  THREADS_KEY, PAGE_SIZE, loadThreads, getThread, setDraft, setScroll,
  addMessage, setMessageState, retryMessage, toggleReaction, pageMessages,
  markRead, setMuted, unreadTotal, searchMessages
} from '../src/threads.mjs'

function fakeStorage(init = {}) {
  const map = new Map(Object.entries(init))
  return {
    map,
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k)
  }
}

test('drafts persist per thread and survive a reload', () => {
  const s = fakeStorage()
  setDraft(s, 'c1', 'hello Jane, call at')
  setDraft(s, 'c2', 'different draft')
  // simulate reload: read straight from storage again
  assert.equal(getThread(s, 'c1').draft, 'hello Jane, call at')
  assert.equal(getThread(s, 'c2').draft, 'different draft')
  assert.equal(getThread(s, 'c3').draft, '')
  setScroll(s, 'c1', 1234)
  assert.equal(getThread(s, 'c1').scroll, 1234)
  assert.ok(s.map.has(THREADS_KEY))
})

test('send-state transitions: queued -> sent, and failed -> retry -> queued', () => {
  const s = fakeStorage()
  const msg = addMessage(s, 'c1', { text: 'hi' })
  assert.equal(msg.state, 'queued')
  assert.equal(msg.mine, true)
  const sent = setMessageState(s, 'c1', msg.id, 'sent')
  assert.equal(sent.state, 'sent')
  assert.equal(getThread(s, 'c1').messages[0].state, 'sent')
  const m2 = addMessage(s, 'c1', { text: 'again' })
  setMessageState(s, 'c1', m2.id, 'failed')
  assert.equal(retryMessage(s, 'c1', m2.id).state, 'queued')
  // no delivered/read states exist in this store
  assert.throws(() => setMessageState(s, 'c1', m2.id, 'delivered'), /Unknown message state/)
  assert.throws(() => setMessageState(s, 'c1', m2.id, 'read'), /Unknown message state/)
})

test('storage failure marks an outgoing message failed instead of losing it', () => {
  const broken = {
    getItem: () => null,
    setItem: () => { throw Error('quota') },
    removeItem: () => {}
  }
  const msg = addMessage(broken, 'c1', { text: 'important' })
  assert.equal(msg.state, 'failed')
  assert.equal(msg.text, 'important')
})

test('pagination: 50-message pages with hasMore', () => {
  const s = fakeStorage()
  for (let i = 0; i < 120; i++) addMessage(s, 'c1', { text: 'm' + i, ts: i })
  const t = getThread(s, 'c1')
  const p1 = pageMessages(t, PAGE_SIZE)
  assert.equal(p1.messages.length, 50)
  assert.equal(p1.messages[0].text, 'm70')
  assert.equal(p1.hasMore, true)
  const p2 = pageMessages(t, PAGE_SIZE * 2)
  assert.equal(p2.messages.length, 100)
  assert.equal(p2.hasMore, true)
  const p3 = pageMessages(t, PAGE_SIZE * 3)
  assert.equal(p3.messages.length, 120)
  assert.equal(p3.hasMore, false)
  assert.equal(p3.total, 120)
})

test('unread counting: incoming increments, markRead resets, muted excluded from total', () => {
  const s = fakeStorage()
  addMessage(s, 'c1', { text: 'from them', mine: false })
  addMessage(s, 'c1', { text: 'and again', mine: false })
  addMessage(s, 'c1', { text: 'mine does not count', mine: true })
  assert.equal(getThread(s, 'c1').unread, 2)
  assert.equal(unreadTotal(loadThreads(s)), 2)
  setMuted(s, 'c1', true)
  assert.equal(unreadTotal(loadThreads(s)), 0) // badge suppressed when muted
  assert.equal(getThread(s, 'c1').unread, 2) // count itself is kept
  markRead(s, 'c1')
  assert.equal(getThread(s, 'c1').unread, 0)
})

test('reactions toggle and replies keep their quote reference', () => {
  const s = fakeStorage()
  const base = addMessage(s, 'c1', { text: 'base' })
  const reply = addMessage(s, 'c1', { text: 'reply', replyTo: base.id })
  assert.equal(reply.replyTo, base.id)
  toggleReaction(s, 'c1', base.id, '👍')
  assert.deepEqual(getThread(s, 'c1').messages[0].reactions, ['👍'])
  toggleReaction(s, 'c1', base.id, '👍')
  assert.deepEqual(getThread(s, 'c1').messages[0].reactions, [])
  assert.throws(() => toggleReaction(s, 'c1', base.id, '🚀'), /Unknown reaction/)
})

test('local search finds messages across threads, newest first', () => {
  const s = fakeStorage()
  addMessage(s, 'c1', { text: 'lunch tomorrow?', ts: 10 })
  addMessage(s, 'c2', { text: 'Lunch was great', ts: 20, mine: false })
  addMessage(s, 'c2', { text: 'unrelated', ts: 30 })
  const hits = searchMessages(s, 'lunch')
  assert.equal(hits.length, 2)
  assert.equal(hits[0].contactId, 'c2')
  assert.equal(hits[1].contactId, 'c1')
  assert.deepEqual(searchMessages(s, 'zzz'), [])
})
