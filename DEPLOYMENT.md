# Clarity — private calls backend: deployment guide

The static page alone cannot connect a link-based private call: the two
browsers need a short-lived place to exchange encrypted connection details.
This repo ships that backend as **Netlify Functions** (no separate server to
run), in `netlify/functions/`:

| File | Endpoint | Job |
| --- | --- | --- |
| `signaling.js` | `/.netlify/functions/signaling` | Rooms (10-min life), host approval, encrypted-payload relay |
| `turn.js` | `/.netlify/functions/turn` | Returns STUN config, plus TURN with temporary credentials when configured |

Room state lives in **Netlify Blobs** (store name `clarity-signaling`).
That is why the root `package.json` exists (`@netlify/blobs`) and why
`netlify.toml` runs `npm install` at build time.

## How the privacy model works (what the server can and cannot see)

- The host's browser generates a fresh **256-bit secret** with Web Crypto and
  puts it in the call link's **URL fragment** (`#k=…`). Fragments are never
  sent to any server; the guest page reads it, then removes it from the
  address bar. It exists only in the two browsers' memory.
- Names, offers, answers and ICE candidates are encrypted in the browser with
  **AES-256-GCM** (fresh 96-bit IV per message; room, role, counter and
  message type bound in as authenticated data). The signaling service stores
  and forwards **ciphertext only** — it cannot read call setup content.
- The host and guest hold separate random authorization tokens; only their
  SHA-256 hashes are stored. A guest cannot poll or send without the guest
  token, which is only issued after they ask to join, and **nothing is
  relayed until the host approves**. A room admits exactly one guest.
- Media and chat themselves never touch any server: they run
  browser-to-browser over WebRTC (DTLS-SRTP for media, DTLS-protected data
  channel for chat). The in-call **safety code** is derived from both peers'
  negotiated DTLS certificate fingerprints — compare it with your caller over
  a separate channel to detect a man-in-the-middle.
- Rooms expire after **10 minutes** whether used or not; ending a call
  deletes the room. Rate limits on room creation and join requests are
  best-effort per-IP counters.

Signaling transport is **HTTPS polling** (about once a second while waiting).
That is a deliberate fit for Netlify Functions, which cannot hold WebSockets
open. Expect call setup to take a few seconds. If setup latency ever matters,
the same protocol can be moved to the WebSocket server in `server/` on any
Node host — the message shapes are identical.

## Deploy steps

1. Push this branch and either merge it to `main` or create a Netlify
   **branch deploy** for `feature/private-calls` to test first.
2. In the Netlify site (friendly-seahorse-9f3760): confirm the build command
   is picked up from `netlify.toml` (`npm install …`) and the functions
   directory is `netlify/functions`. No other settings change — the site
   still publishes the repo root.
3. Netlify Blobs needs no provisioning; the store is created on first write.
4. Smoke-test the endpoints after deploy:
   - `curl https://friendly-seahorse-9f3760.netlify.app/.netlify/functions/turn`
     → JSON with `iceServers` and `turn:false` (until TURN is configured).
   - `curl -X POST …/.netlify/functions/signaling -d '{"action":"create"}'`
     → `{roomId, hostToken, expiresAt}`.
5. Open the site, create a private call link, and run the test matrix below.

## TURN (needed for strict NATs / some mobile carriers)

Without TURN, calls connect when at least one side has a friendly NAT; on
symmetric NATs they will fail. To enable TURN:

1. Run a coturn server (any small VPS) with
   `use-auth-secret` and a long random `static-auth-secret`, listening on
   3478 (and 5349/TLS if you can).
2. In Netlify → Site settings → Environment variables set:
   - `TURN_URLS` — e.g. `turn:turn.example.com:3478?transport=udp,turn:turn.example.com:3478?transport=tcp,turns:turn.example.com:5349`
   - `TURN_SECRET` — the same value as coturn's `static-auth-secret`
   - `STUN_URLS` — optional override (comma-separated)
3. Redeploy (or just re-request the `/turn` endpoint — env changes apply to
   new function invocations). `/turn` now returns `turn:true` and credentials
   that expire in 1 hour. The secret never reaches the browser.

## Test matrix (run before calling this done)

| Test | Expected |
| --- | --- |
| Two independent browsers, host creates link, guest joins | Guest waits → host sees name → Approve → call connects |
| Denied camera/mic | Audio-only and listen-only join offered; no crash |
| Expired link (>10 min) | Guest sees "link expired", no room created |
| Reused link (guest slot taken) | Third visitor sees "room locked" |
| Third guest while call active | Refused (room holds exactly two) |
| Tampered ciphertext (edit a payload) | Receiver drops it; diagnostic counter increments |
| Hang up / close tab | Camera + mic indicators off on both devices; room deleted |
| Chat | Messages pass over the data channel; nothing chat-like in server storage |
| Safety code | Same grouped code on both phones; compare out-of-band |
| Call quality panel | Shows actual decoded resolution per side; 4K badge only on receiver-confirmed 3840×2160 |

## What is NOT verified by shipping this code

- The functions were written to the Netlify Functions + Blobs APIs but, at
  the time this branch was prepared, had **not yet run on Netlify** — the
  smoke tests in step 4 are the first real check.
- No real two-device call has been placed through this signaling path yet.
  Device release, NAT behaviour, TURN relaying and the safety-code flow all
  need the test matrix above on real hardware (Android Chrome + iPhone
  Safari at minimum).
- The GitLab Pages mirror (`.gitlab-ci.yml`) serves the static page only;
  link-based calls need the Netlify deployment (or the Node server in
  `server/`) for signaling.
