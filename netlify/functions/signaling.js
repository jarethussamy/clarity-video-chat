// Clarity private-call signaling — Netlify Function (polling based), v2.
//
// What this does:
//   - Creates short-lived rooms for ONE host + ONE guest. The INVITATION
//     deadline is 10 minutes and governs ADMISSION ONLY: a guest must ask
//     and be approved within it.
//   - On approval the invite is consumed and the room is locked to the
//     approved pair under a SESSION with its own lifetime: a 12-hour hard
//     cap and a 30-minute idle deadline that authorized activity renews.
//     A live call therefore never dies at the 10-minute mark, admission
//     never reopens, and an explicit "end" deletes everything at once.
//   - The guest asks to join; the host must explicitly approve. No signaling
//     payload is relayed to a guest before approval, and the room locks at
//     two participants. Admission writes are atomic (Blobs ETag
//     conditions): exactly one guest can win a race.
//   - Deny leaves a 60-second tombstone so the guest's next poll reads an
//     explicit "denied" state instead of a misleading disappearance.
//   - Relays ONLY opaque AES-256-GCM ciphertext produced by the browsers.
//     The 256-bit link secret lives in the URL fragment (#) and is NEVER
//     sent to this service, so this server cannot read names, offers,
//     answers or ICE candidates.
//   - Host and guest get separate random authorization tokens. Only their
//     SHA-256 hashes are stored. Tokens travel in the Authorization:
//     Bearer header (v2). Migration: POST actions still accept the legacy
//     body token when no header is present, and GET polls accept the
//     legacy query token only for v1 rooms created by the old function.
//
// Storage: Netlify Blobs (strong consistency for admission decisions).
// Rate limits are best-effort (per-IP counters in Blobs); they raise the
// cost of abuse but are not a substitute for a dedicated gateway.
//
// Protocol (JSON, v2):
//   POST {action:"create"}                                  -> {roomId, hostToken, inviteExpiresAt, v:2}
//   POST {action:"request-join", room, name:<ciphertext>}   -> {guestToken, state:"waiting", inviteExpiresAt}
//   POST {action:"approve"|"deny", room}  (Bearer hostToken)
//   POST {action:"send", room, role, payload:<b64>}  (Bearer token) -> {seq}
//   POST {action:"end", room, role}  (Bearer token)
//   GET  ?room=<id>&role=host|guest&since=<seq>  (Bearer token)
//        -> {state, guestRequest:{name}|null, messages:[{seq, from, payload}],
//            inviteExpiresAt, session:{expiresAt, idleExpiresAt}|null}

import { getStore } from "@netlify/blobs";
import { createHash, randomBytes } from "node:crypto";

const INVITE_TTL_MS = 10 * 60 * 1000;   // admission window (was: whole room life)
const SESSION_HARD_MS = 12 * 60 * 60 * 1000; // absolute session cap after approval
const SESSION_IDLE_MS = 30 * 60 * 1000; // idle deadline, renewed by activity
const TOUCH_PERSIST_MS = 60 * 1000;     // persist an idle renewal at most this often
const DENY_GRACE_MS = 60 * 1000;        // denied tombstone lifetime
const MAX_MESSAGES = 400;               // per room, then the room is full
const MAX_PAYLOAD = 64 * 1024;          // ciphertext size cap (SDP fits easily)
const CREATE_LIMIT = 10;                // rooms per IP per 10 minutes
const JOIN_LIMIT = 20;                  // join requests per IP per 10 minutes

const sha256 = (s) => createHash("sha256").update(s).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");
const newRoomId = () => randomBytes(9).toString("base64url"); // 12 chars

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

async function rateLimit(store, kind, ip, limit) {
  const bucket = Math.floor(Date.now() / INVITE_TTL_MS);
  const key = `rl:${kind}:${sha256(ip)}:${bucket}`;
  const current = Number((await store.get(key)) || 0);
  if (current >= limit) return false;
  await store.set(key, String(current + 1), { metadata: { bucket } });
  return true;
}

// Returns { room, etag } | { expired:true } | null.
async function loadRoom(store, roomId) {
  if (!roomId || typeof roomId !== "string" || roomId.length > 32) return null;
  const got = await store.getWithMetadata(`room:${roomId}`, {
    consistency: "strong",
  });
  if (!got || got.data == null) return null;
  const room = JSON.parse(got.data);
  const now = Date.now();

  if (room.v === 2) {
    if (room.state === "denied") {
      if (now > (room.deniedAt || 0) + DENY_GRACE_MS) {
        await store.delete(`room:${roomId}`);
        return null; // tombstone served its purpose; now simply gone
      }
      return { room, etag: got.etag };
    }
    if (room.session) {
      const dead =
        now > room.session.expiresAt || now > room.session.idleExpiresAt;
      if (dead) {
        await store.delete(`room:${roomId}`);
        return { expired: true };
      }
      return { room, etag: got.etag };
    }
    // No session yet: the invitation deadline governs.
    if (now > room.inviteExpiresAt) {
      await store.delete(`room:${roomId}`);
      return { expired: true };
    }
    return { room, etag: got.etag };
  }

  // v1 room (created by the previous function version): legacy semantics —
  // the single expiresAt governed the whole room life.
  if (now > room.expiresAt) {
    await store.delete(`room:${roomId}`);
    return { expired: true };
  }
  room.inviteExpiresAt = room.expiresAt; // normalize for shared code paths
  return { room, etag: got.etag };
}

const saveRoom = (store, room) =>
  store.set(`room:${room.id}`, JSON.stringify(room));

// Conditional write: succeeds only if the stored etag still matches.
// Returns true on success, false on contention.
async function saveRoomIfMatch(store, room, etag) {
  try {
    await store.set(`room:${room.id}`, JSON.stringify(room), {
      onlyIfMatch: etag,
    });
    return true;
  } catch {
    return false;
  }
}

function authorize(room, role, token) {
  if (!token) return false;
  const hash = sha256(token);
  if (role === "host") return hash === room.hostTokenHash;
  if (role === "guest") return room.guest && hash === room.guest.tokenHash;
  return false;
}

function bearer(req) {
  const h = req.headers.get("authorization") || "";
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? m[1].trim() : "";
}

// Renew the session idle deadline on authorized activity. Persisted at
// most once per TOUCH_PERSIST_MS and never past the hard cap. Best
// effort: a lost race just means the next request tries again.
async function touchSession(store, loaded) {
  const { room } = loaded;
  if (room.v !== 2 || !room.session) return;
  const now = Date.now();
  if (now - (room.session.lastActivityAt || 0) < TOUCH_PERSIST_MS) return;
  room.session.lastActivityAt = now;
  room.session.idleExpiresAt = Math.min(
    now + SESSION_IDLE_MS,
    room.session.expiresAt
  );
  await saveRoomIfMatch(store, room, loaded.etag);
}

const sessionView = (room) =>
  room.session
    ? {
        expiresAt: room.session.expiresAt,
        idleExpiresAt: room.session.idleExpiresAt,
      }
    : null;

export default async (req) => {
  const store = getStore({ name: "clarity-signaling", consistency: "strong" });
  const ip =
    req.headers.get("x-nf-client-connection-ip") ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown";

  // ---- polling ------------------------------------------------------------
  if (req.method === "GET") {
    const url = new URL(req.url);
    const roomId = url.searchParams.get("room");
    const role = url.searchParams.get("role");
    const since = Number(url.searchParams.get("since") || 0);
    const loaded = await loadRoom(store, roomId);
    if (!loaded) return json({ state: "not-found" }, 404);
    if (loaded.expired) return json({ state: "expired" });
    const { room } = loaded;
    // v2: header only. v1 rooms: legacy query token still honored.
    const token =
      bearer(req) || (room.v !== 2 ? url.searchParams.get("token") || "" : "");
    if (!authorize(room, role, token)) return json({ error: "unauthorized" }, 403);

    await touchSession(store, loaded);
    const messages =
      room.state === "approved"
        ? room.messages.filter((m) => m.seq > since && m.from !== role)
        : [];
    const out = {
      state: room.state,
      messages,
      inviteExpiresAt: room.inviteExpiresAt,
      session: sessionView(room),
    };
    if (role === "host") {
      out.guestRequest =
        room.state === "waiting" && room.guest
          ? { name: room.guest.name } // ciphertext — host decrypts locally
          : null;
    }
    return json(out);
  }

  if (req.method !== "POST") return json({ error: "method" }, 405);

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad-json" }, 400);
  }
  const action = body.action;
  // v2 auth: Authorization header; legacy body token accepted as fallback.
  const tokenFor = () => bearer(req) || body.token || "";

  // ---- create -------------------------------------------------------------
  if (action === "create") {
    if (!(await rateLimit(store, "create", ip, CREATE_LIMIT)))
      return json({ error: "rate-limited" }, 429);
    const hostToken = newToken();
    const room = {
      v: 2,
      id: newRoomId(),
      hostTokenHash: sha256(hostToken),
      guest: null,
      state: "open", // open -> waiting -> approved | denied -> ended
      messages: [],
      seq: 0,
      createdAt: Date.now(),
      inviteExpiresAt: Date.now() + INVITE_TTL_MS,
      session: null,
    };
    await saveRoom(store, room);
    return json({
      roomId: room.id,
      hostToken,
      inviteExpiresAt: room.inviteExpiresAt,
      v: 2,
    });
  }

  const loaded = await loadRoom(store, body.room);
  if (!loaded) return json({ state: "not-found" }, 404);
  if (loaded.expired) return json({ state: "expired" });
  const { room } = loaded;

  // ---- guest asks to join ---------------------------------------------------
  if (action === "request-join") {
    if (!(await rateLimit(store, "join", ip, JOIN_LIMIT)))
      return json({ error: "rate-limited" }, 429);
    if (typeof body.name !== "string" || body.name.length > MAX_PAYLOAD)
      return json({ error: "bad-name" }, 400);
    // Atomic admission: the room takes exactly one guest. The write is
    // conditioned on the etag we just read; if a competing request-join
    // landed first, our write fails and we re-read to report "locked".
    if (room.guest || room.session)
      return json({ state: "locked" }, 409);
    const guestToken = newToken();
    room.guest = { tokenHash: sha256(guestToken), name: body.name };
    room.state = "waiting";
    if (!(await saveRoomIfMatch(store, room, loaded.etag))) {
      const again = await loadRoom(store, body.room);
      if (again && again.room && again.room.guest)
        return json({ state: "locked" }, 409);
      return json({ error: "contention" }, 409);
    }
    return json({
      guestToken,
      state: "waiting",
      inviteExpiresAt: room.inviteExpiresAt,
    });
  }

  // ---- host approves / denies ----------------------------------------------
  if (action === "approve" || action === "deny") {
    if (!authorize(room, "host", tokenFor()))
      return json({ error: "unauthorized" }, 403);
    if (room.state !== "waiting") return json({ state: room.state }, 409);
    if (action === "deny") {
      // Tombstone: keep the room briefly so the guest's next poll reads
      // an explicit "denied" instead of a vanishing room, then it is
      // deleted by loadRoom once the grace passes.
      room.state = "denied";
      room.deniedAt = Date.now();
      room.messages = [];
      await saveRoom(store, room);
      return json({ state: "denied" });
    }
    // Approval consumes the invitation and starts the session. From
    // here the invite deadline no longer applies to this room at all.
    const now = Date.now();
    room.state = "approved";
    room.session = {
      startedAt: now,
      expiresAt: now + SESSION_HARD_MS,
      idleExpiresAt: now + SESSION_IDLE_MS,
      lastActivityAt: now,
    };
    await saveRoom(store, room);
    return json({ state: "approved", session: sessionView(room) });
  }

  // ---- relay an encrypted payload -------------------------------------------
  if (action === "send") {
    const role = body.role;
    if (!authorize(room, role, tokenFor()))
      return json({ error: "unauthorized" }, 403);
    if (room.state !== "approved")
      return json({ error: "not-approved" }, 403); // nothing flows pre-approval
    if (typeof body.payload !== "string" || body.payload.length > MAX_PAYLOAD)
      return json({ error: "bad-payload" }, 400);
    // Append under an etag condition so two near-simultaneous sends can
    // never overwrite each other's message; bounded retry on contention.
    let current = loaded;
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = current.room;
      if (r.messages.length >= MAX_MESSAGES)
        return json({ error: "room-full" }, 429);
      r.seq += 1;
      r.messages.push({ seq: r.seq, from: role, payload: body.payload });
      if (await saveRoomIfMatch(store, r, current.etag)) {
        await touchSession(store, current);
        return json({ seq: r.seq });
      }
      const again = await loadRoom(store, body.room);
      if (!again || again.expired || !again.room)
        return json({ state: "not-found" }, 404);
      if (!authorize(again.room, role, tokenFor()))
        return json({ error: "unauthorized" }, 403);
      current = again;
    }
    return json({ error: "contention" }, 409);
  }

  // ---- either side ends the room --------------------------------------------
  if (action === "end") {
    const role = body.role === "guest" ? "guest" : "host";
    if (!authorize(room, role, tokenFor()))
      return json({ error: "unauthorized" }, 403);
    await store.delete(`room:${room.id}`);
    return json({ state: "ended" });
  }

  return json({ error: "unknown-action" }, 400);
};

export const config = { path: "/.netlify/functions/signaling" };
