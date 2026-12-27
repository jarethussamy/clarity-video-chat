// Clarity — one-use contact invitations (core logic, store-agnostic).
//
// Rules (product spec, round 3):
//   - An invitation is created with a random id + secret. Only the
//     SHA-256 hash of the secret is stored; the secret is shown once.
//   - Claiming is a POST-only, check-and-set operation: exactly one
//     claim succeeds; a second claim is a conflict; an expired invite
//     is gone; a cancelled invite cannot be claimed.
//   - Reading an invitation (preview / GET) NEVER consumes it.
//   - Rate limits: per-source create and claim-attempt ceilings.
//   - A claimed invitation is only a *request*: the sender must still
//     confirm the account binding in their own app before any contact
//     becomes "linked". This module knows nothing about identities.
//
// The store interface mirrors server/rooms.mjs: async get/set/delete
// plus an atomic update(fn) when the store can provide one. The memory
// store below is single-process and therefore atomic; the Netlify
// Blobs store is NOT transactional — see netlify/functions/invites.js
// for the consistency note. Claiming twice concurrently against an
// eventually-consistent store is a known residual risk, documented in
// docs/INVITES.md, not hidden.

import { createHash, randomBytes } from "node:crypto";

export const INVITE_TTL_MS = 24 * 60 * 60 * 1000; // default 24 h
export const INVITE_MAX_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CREATE_LIMIT = { windowMs: 10 * 60 * 1000, max: 10 };
const CLAIM_LIMIT = { windowMs: 10 * 60 * 1000, max: 20 };

const hash = (s) => createHash("sha256").update(s).digest("hex");
const newToken = (bytes) => randomBytes(bytes).toString("base64url");

export function memoryInviteStore() {
  const map = new Map();
  return {
    async get(id) { return map.get(id) ?? null; },
    async set(id, value) { map.set(id, value); },
    async delete(id) { map.delete(id); },
    // Single-process: read-modify-write here cannot interleave.
    async update(id, fn) {
      const next = fn(map.get(id) ?? null);
      if (next == null) map.delete(id); else map.set(id, next);
      return next;
    },
    _map: map,
  };
}

function rateLimited(buckets, key, { windowMs, max }, now) {
  const b = buckets.get(key) || { start: now, count: 0 };
  if (now - b.start > windowMs) { b.start = now; b.count = 0; }
  b.count += 1;
  buckets.set(key, b);
  return b.count > max;
}

export function createInviteService(store) {
  const buckets = new Map();
  return {
    async create({ source = "anon", ttlMs = INVITE_TTL_MS, now = Date.now() } = {}) {
      if (rateLimited(buckets, `create:${source}`, CREATE_LIMIT, now)) {
        return { status: 429, body: { error: "rate-limited" } };
      }
      const ttl = Math.min(Math.max(ttlMs || INVITE_TTL_MS, 60_000), INVITE_MAX_TTL_MS);
      const id = newToken(12);
      const secret = newToken(32);
      const record = {
        secretHash: hash(secret),
        createdAt: now,
        expiresAt: now + ttl,
        status: "pending", // pending | claimed | cancelled
        claimedAt: null,
      };
      await store.set(id, record);
      return { status: 201, body: { id, secret, expiresAt: record.expiresAt } };
    },

    /** Read-only status for the recipient's preview. NEVER mutates. */
    async peek({ id, now = Date.now() } = {}) {
      const rec = await store.get(id);
      if (!rec) return { status: 404, body: { error: "not-found" } };
      if (now > rec.expiresAt) return { status: 410, body: { error: "expired" } };
      return { status: 200, body: { status: rec.status, expiresAt: rec.expiresAt } };
    },

    async claim({ id, secret, source = "anon", now = Date.now() } = {}) {
      if (rateLimited(buckets, `claim:${source}`, CLAIM_LIMIT, now)) {
        return { status: 429, body: { error: "rate-limited" } };
      }
      if (!id || !secret) return { status: 400, body: { error: "missing-fields" } };
      // Check-and-set. The memory store's update() is atomic in-process;
      // other stores fall back to get+set (see the consistency note in
      // the Netlify function). The transition itself is identical.
      let outcome = null;
      const apply = (rec) => {
        if (!rec) { outcome = { status: 404, body: { error: "not-found" } }; return rec; }
        if (now > rec.expiresAt) { outcome = { status: 410, body: { error: "expired" } }; return rec; }
        if (rec.secretHash !== hash(secret)) { outcome = { status: 403, body: { error: "bad-secret" } }; return rec; }
        if (rec.status === "cancelled") { outcome = { status: 410, body: { error: "cancelled" } }; return rec; }
        if (rec.status === "claimed") { outcome = { status: 409, body: { error: "already-claimed" } }; return rec; }
        outcome = { status: 200, body: { claimed: true, claimedAt: now } };
        return { ...rec, status: "claimed", claimedAt: now };
      };
      if (typeof store.update === "function") {
        await store.update(id, apply);
      } else {
        const rec = await store.get(id);
        const next = apply(rec);
        if (next !== rec && next != null) await store.set(id, next);
      }
      return outcome;
    },

    async cancel({ id, secret, now = Date.now() } = {}) {
      const rec = await store.get(id);
      if (!rec) return { status: 404, body: { error: "not-found" } };
      if (rec.secretHash !== hash(secret ?? "")) return { status: 403, body: { error: "bad-secret" } };
      if (rec.status === "claimed") return { status: 409, body: { error: "already-claimed" } };
      await store.set(id, { ...rec, status: "cancelled" });
      return { status: 200, body: { cancelled: true } };
    },
  };
}
