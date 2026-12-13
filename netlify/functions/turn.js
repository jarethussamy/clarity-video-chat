// Clarity ICE configuration — Netlify Function.
//
// Returns the iceServers array for RTCPeerConnection:
//   - STUN: always (public Google STUN by default, override with STUN_URLS).
//   - TURN: only when the server is configured with TURN_URLS + TURN_SECRET
//     environment variables. Credentials are temporary (coturn REST style):
//     username = unix expiry, credential = base64(HMAC-SHA1(secret, username)).
//     The shared secret itself is NEVER sent to the client or stored in code.
//
// If TURN is not configured, the response says so plainly (turn:false) so the
// app can tell the user that calls may fail on strict NATs — it never invents
// a TURN server.

import { createHmac } from "node:crypto";

const TTL_SECONDS = 3600; // credentials valid for 1 hour

export default async () => {
  const stunUrls = (process.env.STUN_URLS || "stun:stun.l.google.com:19302")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const iceServers = [{ urls: stunUrls }];
  let turn = false;

  const turnUrls = (process.env.TURN_URLS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const secret = process.env.TURN_SECRET || "";

  if (turnUrls.length && secret) {
    const username = String(Math.floor(Date.now() / 1000) + TTL_SECONDS);
    const credential = createHmac("sha1", secret)
      .update(username)
      .digest("base64");
    iceServers.push({ urls: turnUrls, username, credential });
    turn = true;
  }

  return new Response(
    JSON.stringify({ iceServers, turn, ttl: TTL_SECONDS }),
    {
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
      },
    }
  );
};

export const config = { path: "/.netlify/functions/turn" };
