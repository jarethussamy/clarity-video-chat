// Clarity contacts storage — versioned, reversible migration.
//
// v1 lived under 'clarity-contacts-v1' as a bare array cleaned by the old
// strict cleaner (name required). v2 lives under 'clarity-contacts-v2' and
// adds: phoneDisplay, phoneExt, phoneCountry, linkedMatrixId, blocked,
// muted, syncState, identityVerified, verifiedFingerprint.
//
// Migration rules:
//   - The v1 key is NEVER written or deleted by migration or restore, so
//     rolling back is always possible (Settings → Restore v1 contacts data
//     rebuilds v2 from v1 again).
//   - Migration is idempotent: once v2 exists it is read as-is.
//   - Corrupt v1 JSON does not crash and does not produce a v2 key — the
//     caller sees status 'corrupt' and the v1 data is left exactly as found.
//   - Per-record migration is tolerant (never throws on one odd record);
//     user edits go through cleanContact(), which stays strict.

import { token } from './crypto.mjs'

export const V1_KEY = 'clarity-contacts-v1'
export const V2_KEY = 'clarity-contacts-v2'
export const SYNC_STATES = ['off', 'on', 'paused']

export const fields = { name: 'Name', phone: 'Phone', email: 'Email', snapchat: 'Snapchat', instagram: 'Instagram', notes: 'Notes' }
const extraStrings = ['phoneDisplay', 'phoneExt', 'phoneCountry', 'linkedMatrixId', 'verifiedFingerprint']
const allStrings = [...Object.keys(fields), ...extraStrings]

export function labelFor(contact) {
  return contact?.name || contact?.phoneDisplay || contact?.phone || 'Contact'
}

function strictString(raw, k) {
  const v = raw?.[k]
  if (v != null && typeof v !== 'string') throw Error('Invalid contact data.')
  const text = (v || '').trim()
  if (text.length > 5000) throw Error('A contact field is too long.')
  return text
}

/**
 * Strict cleaner for user-created/edited contacts (v2 shape).
 * Name is optional ONLY when the phone is a valid E.164 number — the
 * formatted number then becomes the contact's label.
 */
export function cleanContact(raw) {
  const record = {}
  for (const k of allStrings) record[k] = strictString(raw, k)
  if (!record.name && !/^\+\d{7,15}$/.test(record.phone)) {
    throw Error('A contact needs a name or a valid phone number.')
  }
  return {
    ...record,
    favorite: !!raw.favorite,
    blocked: !!raw.blocked,
    muted: !!raw.muted,
    identityVerified: !!raw.identityVerified,
    syncState: SYNC_STATES.includes(raw.syncState) ? raw.syncState : 'off',
    id: typeof raw.id === 'string' && raw.id ? raw.id : token(12),
    room: typeof raw.room === 'string' && /^[\w-]{5,160}$/.test(raw.room) ? raw.room : ''
  }
}

// Tolerant per-record mapper used only by migration/restore: preserves
// everything preservable from a stored record without ever throwing.
function migrateRecord(raw) {
  const record = {}
  for (const k of allStrings) {
    const v = raw?.[k]
    record[k] = typeof v === 'string' ? v.trim().slice(0, 5000) : v == null ? '' : String(v).slice(0, 5000)
  }
  return {
    ...record,
    favorite: !!raw?.favorite,
    blocked: !!raw?.blocked,
    muted: !!raw?.muted,
    identityVerified: !!raw?.identityVerified,
    syncState: SYNC_STATES.includes(raw?.syncState) ? raw.syncState : 'off',
    id: typeof raw?.id === 'string' && raw.id ? raw.id : token(12),
    room: typeof raw?.room === 'string' && /^[\w-]{5,160}$/.test(raw.room) ? raw.room : ''
  }
}

function parseV1(storage) {
  const text = storage.getItem(V1_KEY)
  if (text == null) return { status: 'empty', rows: [] }
  try {
    const rows = JSON.parse(text)
    if (!Array.isArray(rows)) return { status: 'corrupt', rows: null }
    return { status: 'v1', rows }
  } catch { return { status: 'corrupt', rows: null } }
}

/**
 * Ensure v2 exists and return { contacts, status }.
 * status: 'v2' (already migrated) | 'migrated' | 'empty' | 'corrupt'.
 * contacts is null only for 'corrupt' (v1 left untouched, no v2 written).
 */
export function migrateContacts(storage) {
  const existing = storage.getItem(V2_KEY)
  if (existing != null) {
    try {
      const rows = JSON.parse(existing)
      if (Array.isArray(rows)) return { contacts: rows.map(migrateRecord), status: 'v2' }
    } catch { /* fall through and rebuild from v1 */ }
  }
  const { status, rows } = parseV1(storage)
  if (status === 'corrupt') return { contacts: null, status: 'corrupt' }
  const contacts = rows.map(migrateRecord)
  storage.setItem(V2_KEY, JSON.stringify(contacts))
  return { contacts, status: status === 'v1' ? 'migrated' : 'empty' }
}

/** Rebuild v2 from the untouched v1 data (Settings restore action). */
export function restoreV1Contacts(storage) {
  const { status, rows } = parseV1(storage)
  if (status === 'corrupt') return { contacts: null, status: 'corrupt' }
  const contacts = rows.map(migrateRecord)
  storage.setItem(V2_KEY, JSON.stringify(contacts))
  return { contacts, status: 'restored' }
}

function defaultStorage() {
  try { return globalThis.localStorage } catch { return null }
}

/** Contacts for the UI: v2 array, or null when storage is unusable/corrupt. */
export function readContacts(storage = defaultStorage()) {
  if (!storage) return null
  try { return migrateContacts(storage).contacts } catch { return null }
}

export function writeContacts(storage, contacts) {
  storage.setItem(V2_KEY, JSON.stringify(contacts))
}

/** Digits-only comparison key for search (never used for identity). */
export function digitsOf(value) {
  return String(value ?? '').replace(/\D/g, '')
}
