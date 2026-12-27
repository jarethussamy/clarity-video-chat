/**
 * Clarity — encrypted contact sync over Matrix (repo module).
 *
 * Design (product spec section 3, "distinguish sync from discovery"):
 *   - OFF by default. Local-only is the default state of the app.
 *   - Sync covers ONLY contacts the user explicitly marks, and ONLY
 *     between the user's OWN verified devices — via a private,
 *     end-to-end-encrypted, self-only Matrix room (invite-only, the
 *     user's other devices are the only other members).
 *   - Contact changes travel as encrypted message events with:
 *       id            — the contact's stable local UUID
 *       revision      — monotonically increasing per contact
 *       eventId       — idempotent sync-event id (dedupe on replay)
 *       deleted       — tombstone flag; a tombstone with a higher
 *                       revision beats any older live record, so a stale
 *                       device can never resurrect a deleted contact
 *       record        — the synced subset ONLY: name, E.164 phone,
 *                       display format, favorite, social handles
 *   - NEVER synced: notes, personal room names/links, invite links,
 *     device-local ids, thread contents, trust/verification state.
 *   - Names/numbers never appear in room state, aliases, topics, push
 *     payloads or analytics — the room is unnamed and content is E2EE.
 *   - Keys are shared only after membership + device verification are
 *     confirmed by the client module (src/matrix/client.js).
 *
 * Pause / remove-local / delete-synced are three different operations:
 *   pauseSync()        — stop sending; both copies remain.
 *   removeLocalCopy()  — delete on this device; synced copy remains and
 *                        will return on the next full reconcile unless
 *                        the contact is also unsynced first.
 *   deleteSyncedCopy() — write a tombstone, then delete locally; the
 *                        tombstone stays in encrypted history (explained
 *                        to the user as a backup limit, not hidden).
 *
 * Status: written against the client module's API. NOT run against a
 * live homeserver in this environment (see docs/MESSAGING.md).
 */

export const SYNC_EVENT_TYPE = "com.clarity.contact.v1";

export function contactSyncRoomOptions(selfUserId) {
  return {
    preset: "private_chat",
    invite: [], // other devices join via the user's own account invites
    initial_state: [
      {
        type: "m.room.encryption",
        state_key: "",
        content: { algorithm: "m.megolm.v1.aes-sha2" },
      },
      // Power levels: only the account owner administers the room.
      {
        type: "m.room.power_levels",
        state_key: "",
        content: { users: { [selfUserId]: 100 }, users_default: 100 },
      },
    ],
    // No name, no topic: metadata minimisation.
  };
}

const SYNCED_FIELDS = ["name", "phone", "phoneDisplay", "favorite", "snapchat", "instagram"];

export function toSyncRecord(contact, revision, eventId) {
  const record = {};
  for (const f of SYNCED_FIELDS) {
    if (contact[f] !== undefined) record[f] = contact[f];
  }
  return {
    id: contact.id,
    revision,
    eventId,
    deleted: false,
    record,
  };
}

export function tombstone(contact, revision, eventId) {
  return { id: contact.id, revision, eventId, deleted: true, record: null };
}

/**
 * Merge an incoming sync event into the local map. Pure function.
 * Rules: unknown id + live record -> add; higher revision wins;
 * tombstone with revision >= local wins and deletes; equal/lower
 * revisions and duplicate eventIds are ignored (idempotent).
 */
export function applySyncEvent(localById, seenEventIds, event) {
  if (!event || !event.id || seenEventIds.has(event.eventId)) {
    return { changed: false, conflict: null };
  }
  const local = localById.get(event.id);
  if (local && event.revision < local.revision) {
    return { changed: false, conflict: null }; // stale device — ignore
  }
  if (local && event.revision === local.revision && !event.deleted) {
    // Same revision, different content = a real conflict for human review.
    const differs = SYNCED_FIELDS.some(
      (f) => JSON.stringify(local[f]) !== JSON.stringify(event.record?.[f]));
    if (differs) return { changed: false, conflict: { local, incoming: event } };
    return { changed: false, conflict: null };
  }
  seenEventIds.add(event.eventId);
  if (event.deleted) {
    localById.delete(event.id);
    return { changed: true, conflict: null, deleted: event.id };
  }
  localById.set(event.id, { ...event.record, id: event.id, revision: event.revision });
  return { changed: true, conflict: null };
}
