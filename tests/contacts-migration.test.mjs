import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  V1_KEY, V2_KEY, migrateContacts, restoreV1Contacts, readContacts, cleanContact, labelFor
} from '../src/contacts-store.mjs'

function fakeStorage(init = {}) {
  const map = new Map(Object.entries(init))
  const writes = []
  return {
    map, writes,
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { writes.push(k); map.set(k, String(v)) },
    removeItem: k => map.delete(k)
  }
}

const v1rows = [
  { name: 'Jane Doe', phone: '+14345550123', email: 'jane@example.com', snapchat: '', instagram: '',
    notes: 'college', favorite: true, id: 'c1', room: 'clarity-room-1' },
  { name: 'Bob', phone: '', email: '', snapchat: 'bob', instagram: '', notes: '',
    favorite: false, id: 'c2', room: '' }
]
const v1text = JSON.stringify(v1rows)

test('v1->v2 migration preserves records, rooms, favorites and ids', () => {
  const s = fakeStorage({ [V1_KEY]: v1text })
  const { contacts, status } = migrateContacts(s)
  assert.equal(status, 'migrated')
  assert.equal(contacts.length, 2)
  assert.equal(contacts[0].id, 'c1')
  assert.equal(contacts[0].room, 'clarity-room-1')
  assert.equal(contacts[0].favorite, true)
  assert.equal(contacts[0].notes, 'college')
  assert.equal(contacts[1].snapchat, 'bob')
  // v2 fields exist with safe defaults
  for (const c of contacts) {
    assert.equal(c.phoneDisplay, '')
    assert.equal(c.phoneExt, '')
    assert.equal(c.phoneCountry, '')
    assert.equal(c.linkedMatrixId, '')
    assert.equal(c.blocked, false)
    assert.equal(c.muted, false)
    assert.equal(c.syncState, 'off')
    assert.equal(c.identityVerified, false)
    assert.equal(c.verifiedFingerprint, '')
  }
  // and v2 was persisted
  assert.deepEqual(JSON.parse(s.map.get(V2_KEY)), contacts)
})

test('v1 key is byte-identical after migration', () => {
  const s = fakeStorage({ [V1_KEY]: v1text })
  migrateContacts(s)
  assert.equal(s.map.get(V1_KEY), v1text)
  assert.ok(!s.writes.includes(V1_KEY))
})

test('migration is idempotent: second run reads v2 and writes nothing', () => {
  const s = fakeStorage({ [V1_KEY]: v1text })
  const first = migrateContacts(s)
  const writesAfterFirst = s.writes.length
  const second = migrateContacts(s)
  assert.equal(second.status, 'v2')
  assert.deepEqual(second.contacts, first.contacts)
  assert.equal(s.writes.length, writesAfterFirst)
})

test('restore rebuilds v2 from the untouched v1 data', () => {
  const s = fakeStorage({ [V1_KEY]: v1text })
  migrateContacts(s)
  // user edits v2 afterwards (adds someone, deletes Jane)
  const edited = JSON.parse(s.map.get(V2_KEY)).filter(c => c.id !== 'c1')
  s.map.set(V2_KEY, JSON.stringify(edited))
  const { contacts, status } = restoreV1Contacts(s)
  assert.equal(status, 'restored')
  assert.equal(contacts.length, 2)
  assert.equal(contacts[0].id, 'c1')
  assert.equal(s.map.get(V1_KEY), v1text)
})

test('corrupt v1 JSON does not crash, writes no v2, leaves v1 untouched', () => {
  const s = fakeStorage({ [V1_KEY]: '{not json' })
  let out
  assert.doesNotThrow(() => { out = migrateContacts(s) })
  assert.equal(out.status, 'corrupt')
  assert.equal(out.contacts, null)
  assert.equal(s.map.has(V2_KEY), false)
  assert.equal(s.map.get(V1_KEY), '{not json')
  assert.equal(readContacts(s), null)
})

test('non-array v1 JSON is treated as corrupt, not as an empty list', () => {
  const s = fakeStorage({ [V1_KEY]: '{"name":"x"}' })
  assert.equal(migrateContacts(s).status, 'corrupt')
  assert.equal(s.map.has(V2_KEY), false)
})

test('fresh storage migrates to an empty v2 list', () => {
  const s = fakeStorage()
  const { contacts, status } = migrateContacts(s)
  assert.equal(status, 'empty')
  assert.deepEqual(contacts, [])
  assert.deepEqual(JSON.parse(s.map.get(V2_KEY)), [])
})

test('cleanContact: name optional when a valid E.164 phone exists', () => {
  const c = cleanContact({ phone: '+14345550123' })
  assert.equal(c.name, '')
  assert.equal(labelFor(c), '+14345550123')
  const d = cleanContact({ phone: '+442079460958', phoneDisplay: '+44 20 7946 0958' })
  assert.equal(labelFor(d), '+44 20 7946 0958')
})

test('cleanContact: still strict without name and valid phone', () => {
  assert.throws(() => cleanContact({}), /name or a valid phone/)
  assert.throws(() => cleanContact({ phone: '555-0123' }), /name or a valid phone/)
  assert.throws(() => cleanContact({ name: 'X', phone: 42 }), /Invalid contact data/)
  assert.throws(() => cleanContact({ name: 'x'.repeat(5001) }), /too long/)
  const named = cleanContact({ name: 'Named', room: 'bad room!' })
  assert.equal(named.room, '') // room pattern still enforced
  assert.equal(named.syncState, 'off')
  assert.equal(cleanContact({ name: 'S', syncState: 'paused' }).syncState, 'paused')
  assert.equal(cleanContact({ name: 'S', syncState: 'bogus' }).syncState, 'off')
})
