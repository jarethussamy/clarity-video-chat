// Clarity — one-use contact invitations (Netlify Function).
//
// POST {action:"create", ttlMinutes?}        -> 201 { id, secret, expiresAt }
// POST {action:"peek", id}                   -> 200 { status, expiresAt } (never consumes)
// POST {action:"claim", id, secret}          -> 200 once; 409 / 410 / 403 otherwise
// POST {action:"cancel", id, secret}         -> 200 { cancelled:true }
//
// Any non-POST method is rejected: a link preview or GET must never be
// able to consume an invitation.
//
// Storage: Netlify Blobs, same store family as signaling.js. CONSISTENCY
// NOTE (honest): Blobs reads/writes are not a transactional CAS. The
// claim path does check-and-set, and two claims racing inside the
// propagation window could both observe "pending". The window is small
// and the consequence is bounded — a claim only creates a *request*;
// the sender must still confirm the account binding in-app before any
// contact links, so a double claim cannot link the wrong account. This
// is documented in docs/INVITES.md rather than papered over.

import { getStore } from "@netlify/blobs";
import { createInviteService } from "../../server/invites.mjs";

function blobsInviteStore() {
  const store = getStore({ name: "clarity-invites", consistency: "strong" });
  return {
    async get(id) {
      const v = await store.get(id, { type: "json" });
      return v ?? null;
    },
    async set(id, value) { await store.setJSON(id, value); },
    async delete(id) { await store.delete(id); },
  };
}

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json", "cache-control": "no-store" },
});

export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "method-not-allowed" });
  let data;
  try { data = await req.json(); } catch { return json(400, { error: "bad-json" }); }
  const source = req.headers.get("x-nf-client-connection-ip") || "anon";
  const svc = createInviteService(blobsInviteStore());
  try {
    switch (data?.action) {
      case "create": {
        const ttlMs = Number(data.ttlMinutes) > 0 ? Number(data.ttlMinutes) * 60_000 : undefined;
        const r = await svc.create({ source, ttlMs });
        return json(r.status, r.body);
      }
      case "peek": {
        const r = await svc.peek({ id: String(data.id || "") });
        return json(r.status, r.body);
      }
      case "claim": {
        const r = await svc.claim({ id: String(data.id || ""), secret: String(data.secret || ""), source });
        return json(r.status, r.body);
      }
      case "cancel": {
        const r = await svc.cancel({ id: String(data.id || ""), secret: String(data.secret || "") });
        return json(r.status, r.body);
      }
      default:
        return json(400, { error: "unknown-action" });
    }
  } catch {
    return json(500, { error: "invite-service-error" });
  }
};
