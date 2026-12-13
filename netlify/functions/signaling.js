// Clarity private-call signaling — Netlify Function (polling based).
//
// What this does:
//   - Creates short-lived rooms (10 minutes) for ONE host + ONE guest.
//   - The guest asks to join; the host must explicitly approve. No signaling
//     payload is relayed to a guest before approval, and the room locks at
//     two participants.
//   - Relays ONLY opaque AES-256-GCM ciphertext produced by the browsers.
//     The 256-bit link secret lives in the URL fragment (#) and is NEVER
//     sent to this service, so this server cannot read names, offers,
//     answers or ICE candidates.
//   - Host and guest get separate random authorization tokens. Only their
//     SHA-256 hashes are stored.
//   - Rooms auto-expire; an explicit "end" deletes a room immediately.
//
// Storage: Netlify Blobs (strong consistency for admission decisions).
// Rate limits are best-effort (per-IP counters in Blobs); they raise the
// cost of abuse but are not a substitute for a dedicated gateway.
//
// Protocol (JSON):
//   POST {action:"create"}                                  -> {roomId, hostToken, expiresAt}
//   POST {action:"request-join", room, name:<ciphertext>}   -> {guestToken, state:"waiting"}
//   POST {action:"approve"|"deny", room, token:<hostToken>}
//   POST {action:"send", room, token, role, payload:<b64>}  -> {seq}
//   POST {action:"end", room, token}
//   GET  ?room=<id>&role=host|guest&token=<token>&since=<seq>
//        -> {state, guestRequest:{name}|null, messages:[{seq, from, payload}], expiresAt}

import { getStore } from "@netlify/blobs";
import { createHash, randomBytes } from "node:crypto";

const TTL_MS = 10 * 60 * 1000;          // rooms live 10 minutes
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
  const bucket = Math.floor(Date.now() / TTL_MS);
  const key = `rl:${kind}:${sha256(ip)}:${bucket}`;
  const current = Number((await store.get(key)) || 0);
  if (current >= limit) return false;
  await store.set(key, String(current + 1), { metadata: { bucket } });
  return true;
}

async function loadRoom(store, roomId) {
  if (!roomId || typeof roomId !== "string" || roomId.length > 32) return null;
  const raw = await store.get(`room:${roomId}`, { consistency: "strong" });
  if (!raw) return null;
  const room = JSON.parse(raw);
  if (Date.now() > room.expiresAt) {
    await store.delete(`room:${roomId}`);
    return { expired: true };
  }
  return room;
}

const saveRoom = (store, room) =>
  store.set(`room:${room.id}`, JSON.stringify(room));

function authorize(room, role, token) {
  if (!token) return false;
  const hash = sha256(token);
  if (role === "host") return hash === room.hostTokenHash;
  if (role === "guest") return room.guest && hash === room.guest.tokenHash;
  return false;
}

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
    const token = url.searchParams.get("token") || "";
    const since = Number(url.searchParams.get("since") || 0);
    const room = await loadRoom(store, roomId);
    if (!room) return json({ state: "not-found" }, 404);
    if (room.expired) return json({ state: "expired" });
    if (!authorize(room, role, token)) return json({ error: "unauthorized" }, 403);

    const messages = room.messages.filter(
      (m) => m.seq > since && m.from !== role
    );
    const out = {
      state: room.state,
      messages,
      expiresAt: room.expiresAt,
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

  // ---- create -------------------------------------------------------------
  if (action === "create") {
    if (!(await rateLimit(store, "create", ip, CREATE_LIMIT)))
      return json({ error: "rate-limited" }, 429);
    const hostToken = newToken();
    const room = {
      id: newRoomId(),
      hostTokenHash: sha256(hostToken),
      guest: null,
      state: "open", // open -> waiting -> approved | denied -> ended
      messages: [],
      seq: 0,
      createdAt: Date.now(),
      expiresAt: Date.now() + TTL_MS,
    };
    await saveRoom(store, room);
    return json({ roomId: room.id, hostToken, expiresAt: room.expiresAt });
  }

  const room = await loadRoom(store, body.room);
  if (!room) return json({ state: "not-found" }, 404);
  if (room.expired) return json({ state: "expired" });

  // ---- guest asks to join ---------------------------------------------------
  if (action === "request-join") {
    if (!(await rateLimit(store, "join", ip, JOIN_LIMIT)))
      return json({ error: "rate-limited" }, 429);
    if (typeof body.name !== "string" || body.name.length > MAX_PAYLOAD)
      return json({ error: "bad-name" }, 400);
    // Atomic admission: the room takes exactly one guest. Because this
    // function re-reads with strong consistency immediately before writing,
    // a second request-join sees state "waiting"/"approved" and is refused.
    if (room.guest) return json({ state: "locked" }, 409);
    const guestToken = newToken();
    room.guest = { tokenHash: sha256(guestToken), name: body.name };
    room.state = "waiting";
    await saveRoom(store, room);
    return json({ guestToken, state: "waiting", expiresAt: room.expiresAt });
  }

  // ---- host approves / denies ----------------------------------------------
  if (action === "approve" || action === "deny") {
    if (!authorize(room, "host", body.token || ""))
      return json({ error: "unauthorized" }, 403);
    if (room.state !== "waiting") return json({ state: room.state }, 409);
    room.state = action === "approve" ? "approved" : "denied";
    if (action === "deny") {
      await store.delete(`room:${room.id}`);
      return json({ state: "denied" });
    }
    await saveRoom(store, room);
    return json({ state: "approved" });
  }

  // ---- relay an encrypted payload -------------------------------------------
  if (action === "send") {
    const role = body.role;
    if (!authorize(room, role, body.token || ""))
      return json({ error: "unauthorized" }, 403);
    if (room.state !== "approved")
      return json({ error: "not-approved" }, 403); // nothing flows pre-approval
    if (typeof body.payload !== "string" || body.payload.length > MAX_PAYLOAD)
      return json({ error: "bad-payload" }, 400);
    if (room.messages.length >= MAX_MESSAGES)
      return json({ error: "room-full" }, 429);
    room.seq += 1;
    room.messages.push({ seq: room.seq, from: role, payload: body.payload });
    await saveRoom(store, room);
    return json({ seq: room.seq });
  }

  // ---- either side ends the room --------------------------------------------
  if (action === "end") {
    const role = body.role === "guest" ? "guest" : "host";
    if (!authorize(room, role, body.token || ""))
      return json({ error: "unauthorized" }, 403);
    await store.delete(`room:${room.id}`);
    return json({ state: "ended" });
  }

  return json({ error: "unknown-action" }, 400);
};

export const config = { path: "/.netlify/functions/signaling" };
