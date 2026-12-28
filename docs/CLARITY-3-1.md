# Clarity 3.1 — "Keep a conversation going" (feature/clarity-3-1)

Status as of 2026-12-28. Built on `feature/first-conversation`
(round 4). Branch only — production (`main`) untouched. Rollback:
ignore/revert this branch; no data migration (all rounds 1–4 stores,
keys and backups unchanged). Feature flags live in `config.js`:
`features: { videoVoicemail, moveCall, voiceIsolation, drop }` —
each defaults on; set one to `false` to hide that feature completely.

Repo checks on this branch: `npm ci` clean (76 packages),
`npm test` 45/45, `npm run build` OK, `npm run check` OK
(index.html 447,146 bytes), `npm run lab:adaptation` OK,
`build:vendor` / `build:icons` regenerate at production sizes.

STARTUP DEFECT FOUND + FIXED 2026-12-28 (post-push): the 3.1 Drop
filename sanitizer's regex contained raw control bytes (NUL + 0x1F)
instead of the `\u0000-\u001f` escape text. Browsers replace NUL in
page source with U+FFFD, making the character-class range invalid,
so the entire main script failed to parse and the app hung on
"Loading Clarity…". Node-side checks could not see this (Node reads
the raw bytes as a valid range). Fixed by replacing the two raw
bytes with the escape text in both the Space build and this branch;
re-verified by parsing the extracted main script under browser
semantics (NUL→U+FFFD substitution) plus the full repo suite.
Lesson: single-file builds need a raw-control-byte scan — the file
now contains zero raw control bytes outside tab/newline/CR.

## Per-feature status

### Video voicemail — partially working
Implemented end to end in code: outgoing linked call unanswered
(45 s ring, cancel-while-ringing, or expired link) → tracks stop →
"No answer" prompt to the CALLER only (blocked/muted contacts
suppressed) → recorder (permission on tap, preview, flip, mic
toggle, timer, 60 s limit + byte cap from the homeserver's
advertised upload limit, 25 MB stated fallback, mimeType
negotiation, voice-only on camera denial, Play/Retake/Delete/Send,
never auto-send) → sent through the round-4 encrypted attachment
pipeline as m.video with a stable recording id (retries cannot
duplicate) → playable thread card with duration + Call back. No
secure delivery path → recording is not offered; a fresh guest call
link is offered instead.
Known limits: upload progress shows only when the SDK progress
callback actually fires (indeterminate otherwise, never invented);
incoming Matrix media received while offline still reconciles
through the round-4 handler, which is text-focused — the playable
card is guaranteed for recordings made/sent from this device and
locally stored copies.
Untested: record/send/receive against a real homeserver, mic-denial
and cancelled-upload journeys on a device.

### Move call — partially working (implemented, untested end-to-end)
More → Move call in linked 1:1 calls. Seamless path lists only
same-account devices that are SDK-verified AND answer an encrypted
to-device ping (`app.clarity.call.transfer.*`) inside the TTL.
Request is short-lived, single-use, bound to call/account/target;
carries no session keys or live room secret. Target gets "Continue
call here?" (Accept/Decline), starts a fresh muted/camera-off call
through the normal path; the source ends its leg only on
transfer-confirmed. Decline/timeout/offline/failed verification
leaves the original call untouched with a plain explanation. Screen
share disables the seamless path. Everything else gets only the
labeled fallback "End and call back on this device" (confirmation
required). Guest/external calls excluded.
Untested: any real two-device transfer.

### Voice isolation + smart quality — partially working
Mic menu Standard / Voice isolation: browser echo cancellation +
noise suppression + auto gain applied via constraints and verified
by reading `getSettings()` back; nothing stacked on top. No WASM
noise processor is bundled or offered (none could be pinned from a
maintained source inside this build). Local-only mic test
(record/play/stop, auto-deletes, never uploaded). Low-light is
PREVIEW-ONLY and labeled as such in the UI (self-disables below
~15 fps) — the sent video is not corrected. Quality modes Auto /
Data saver / High quality wired into the existing getStats
adaptation + sender ceilings; labels only from measured data. One
"Reconnecting…" banner, bounded retries, then Retry / Audio only.
Untested: network-change behavior and Data-saver traffic reduction
on real devices/networks.

### Clarity Drop — partially working (implemented, untested end-to-end)
"Send with Clarity Drop" in the thread attachment row + "Send or
receive files" on Calls; guests need no account. Pairing is its own
one-time signaling room (purpose "drop", secret only in the link
fragment, explicit in-page claim — previews never consume it), with
QR + copy link + manual code. Manifest (names/sizes/SHA-256
digests) travels only inside the protected channel; zero bytes move
before Accept. Data-channel transport, chunks
min(64 KB, maxMessageSize/2), bufferedAmount low-water flow
control, per-file progress + Cancel on both sides, states Waiting /
Sending / Paused / Verifying / Received / Failed on both sides.
Receiver streams to a File System Access destination chosen inside
the Accept tap where supported (download fallback otherwise);
200 MB per-transfer conservative limit shown before sending;
filenames sanitized; never auto-opens; size + SHA-256 verified
before Received. Resume honored only when transfer id AND file
digest match and offsets agree — otherwise a clean restart of that
file; partials cleared on cancel/expiry. Described honestly as
DTLS-encrypted transport; relay use (and its bandwidth cost) is
stated when it happens; never claimed always-direct or AES-256.
Untested: photo/batch/~150 MB transfers, QR expiry, interruption +
resume, relay-only routing, on any real browser/device pair.

### Small improvements — partially working
Quick reply on incoming linked requests ("Can I call you back?"
preset + custom, recipient shown, explicit Send, Deny separate);
Silence unknown callers toggle; private usernames (display name is
not a phone number); Linked devices screen (real SDK device list,
last activity, verification state, revocation via deleteDevice with
the server's password/UAA flow; current device = sign-out, labeled);
relay-only mode gated on a checked working TURN (iceTransportPolicy
"relay" on calls AND Drop, fails closed); disappearing messages
LOCAL-ONLY with plain limits copy (screenshots/copies/backups/
offline devices can keep content — never promised as erasure; no
view-once); swipe-to-reply + double-tap reaction with the buttons
kept as accessible alternatives; config/diagnostics stay in
Advanced; nothing sensitive is logged.

## Blocked on owner/provider steps (docs/PROVIDERS.md)

- Homeserver in `config.js` for every Matrix-dependent feature
  (voicemail delivery, Move Call, linked devices).
- TURN for relay-only mode and Drop/call relay fallback.
- The Netlify signaling/invites backend also serves Drop pairing.

## Not run anywhere (do not read as passing)

Alice/Bob encrypted-message acceptance; the two-peer call lab;
reconnection exchanging fresh signaling after a one-time room
closes (still a lab-only claim — a method call is not recovery);
all five 3.1 demonstration journeys on physical Android/iPhone/
desktop. Manual test steps for each journey are in the round-5
build report (chat, 2026-12-28) and summarized in the feature
sections above.
