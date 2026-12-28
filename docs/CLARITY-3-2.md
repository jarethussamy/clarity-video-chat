# Clarity 3.2 — "Keep private calls connected" (feature/clarity-3-2)

Status as of 2026-12-28. Built on `feature/clarity-3-1` @ 9aabf86.
Branch only — production (`main`) untouched. Rollback: ignore/revert
this branch. No data migration: contacts, history, drafts, backups,
link formats, Drop, voicemail and Move call all preserved. The
signaling protocol is versioned (v2); the v2 backend still accepts
legacy POST body tokens and v1-room query tokens for one version.

## The headline fix (§1) — a live call no longer dies at minute 10

Root cause, verified in the old code: one `expiresAt` governed the
whole room, and `loadRoom` deleted the room when it passed — so an
approved, connected call lost its signaling (and the client's poll
treated expiry as fatal) ten minutes after the link was created.

v2 design (netlify/functions/signaling.js, rewritten):
- The 10-minute deadline governs ADMISSION ONLY (create →
  request-join → approve/deny must complete inside it).
- Approval consumes the invite and starts a SESSION: 12-hour hard
  cap + 30-minute idle deadline renewed by authorized activity
  (persisted at most once a minute). Admission never reopens;
  `end` deletes everything immediately.
- Join and send are atomic under Blobs ETag conditions
  (onlyIfMatch): exactly one guest wins a race; simultaneous sends
  cannot overwrite each other (bounded retry).
- Deny leaves a 60-second tombstone so the guest's next poll reads
  an explicit "denied" instead of a vanishing room.
- Role tokens travel in `Authorization: Bearer` headers. GET polls
  are header-only for v2 rooms (query token → 403, verified live).
- TURN (netlify/functions/turn.js) already issued short-lived
  HMAC credentials (1 h) — unchanged.

Client (index.html): session-aware polling (invite deadline ignored
after approval; transport/HTTP failures are "unreachable" with
1 s→8 s jittered backoff, media untouched, never endCall; a 403 on
an admitted session escalates only after 3 consecutive polls);
rebuilt ICE restart (either side may drive, epoch-tagged offers,
host wins ties, same RTCPeerConnection reused, bounded send
retries, "Reconnecting…" clears only on observed RTP/data-channel
progress with a 5 s dc ping during recovery); failed recovery offers
Retry / Audio only / End call, and Audio only renegotiates with the
video sender emptied and the camera track stopped.

## §2–§5 (client)

- One QUALITY_LADDER (4K→1440p→1080p→720p→480p→360p) drives
  chooseQualityMode, the pre-call target and the in-call menu. High
  quality prefers 3840×2160@30 and steps down; Data saver targets
  480p; manual limits + 60 fps under Advanced. Live changes go to
  the camera track (capped by the camera's own capabilities,
  step-down retry ×3, rollback on failure, camera never forced on)
  and the video sender; adaptation uses outbound limitation, encode
  time, fps, available bitrate and receiver-reported loss for our
  stream; local download problems no longer step sending down;
  low-light preview processing is shed before resolution.
- Codec preferences on the video transceiver only: AV1 > VP9 >
  H.264 > HEVC (preserved) > VP8, RTX/FEC retained,
  MediaCapabilities smoothness consulted; negotiated codec shown
  per direction from stats.
- "Their device receives": validated {t:'qrpt',w,h,dec,src} reports
  every 3 s over the existing protected data channel; the badge
  ("They're receiving 4K/1440p/…") requires two consecutive fresh
  reports at that rung with framesDecoded advancing, and clears on
  a lower report, stall, source change, disconnect or two missed
  intervals. Otherwise "Waiting for video" / "Unavailable".
- Silence unknown callers + Quick reply bind to an authenticated
  contact ID only (linked Matrix identity or completed safety-code
  verification). A name-matching guest is "Unverified guest".
  Encrypted ≠ Identity verified; verification resets when the DTLS
  fingerprint pair changes. Direct/Relayed comes from BOTH
  endpoints of the selected candidate pair, else "Unknown". Drop
  polling moved to the same header auth.
- First minute: a fresh install leads Calls with "Start a video
  call" and "Join with a link"; group calls sit behind one
  "Group call (external)" action with a Jitsi privacy notice;
  visible "&amp;" entities replaced with plain words ("Video and
  audio"); the dead captions control hides when no captions module
  is installed; low-light stays labeled preview-only.

## Test results

PASSED (executed here):
- Repo suite: npm ci clean; npm test 48/48 (45 prior + 3 new
  startup-parse tests); npm run build OK; npm run check OK
  (index.html 475,773 bytes); npm run lab:adaptation OK;
  build:vendor + build:icons regenerate at production sizes;
  signaling.js syntax-checked.
- NEW startup test (tests/startup-parse.test.mjs): parses every
  inline script under browser semantics (NUL→U+FFFD) and rejects
  raw control bytes — the guard for the 3.1 startup failure class.
- LIVE backend lifecycle test: the shipped v2 signaling handler was
  served locally (server/local.mjs lab mode, in-memory Blobs shim)
  and driven over real HTTP — create (v:2 + inviteExpiresAt),
  request-join → waiting, second join → 409 locked, approve via
  Bearer → session (+12 h / +30 min idle), send → seq 1, guest poll
  delivers the message with the session object, query-string token
  on a v2 room → 403, end → ended, poll after end → 404, and on a
  second room: deny → guest poll reads state "denied" (tombstone).
  All assertions passed.
- Client source checks (builder): main script parses after browser
  NUL substitution; zero raw control bytes; no sigGet caller passes
  a token in the query; no name-equality caller matching remains;
  chooseQualityMode derives from QUALITY_LADDER (no hard-coded
  1080p30).

LAB PLUMBING (fixed, still unexecuted): the two-peer lab previously
could not exercise the shipped app at all — fixtures.js only allowed
the legacy /api/room route and the local server only implemented
the legacy rooms.mjs protocol. Now: fixtures pass through (and
record, with headers) exactly the shipped function paths; server/
local.mjs in CLARITY_LAB=1 mode serves the REAL signaling/turn
handlers via the Blobs shim; lab.js selectors were aligned to the
shipped UI (Approve — start the call; Quality mode select; Chat
message input; .chatlog; unmuted-video remote frame; safety code
via More → Safety code) and the dead pairing-codes mode was
removed (the app deleted code pairing in round 1). Run it with:
npm run build && npm run lab && npm run lab:serve, then open
/lab.html. It still needs a real browser — NOT run in this sandbox.

UNTESTED (needs hardware/services that do not exist here):
- Spec case 1 (admission race in two browsers, name-spoof guest) —
  backend half proven over HTTP above; the browser half is not.
- Spec case 2 (15-minute call across the 10-minute mark, network
  switch after minute 10, TURN-only, unavailable TURN) — Blocked
  in this environment; the protocol half is proven, the media half
  has never run.
- Spec case 3 (Data saver → High quality measured dimensions on a
  capable pair, 720p camera, weak connection, stale-badge clearing).
- Spec case 4 (Android Chrome / iPhone Safari / desktop, denied
  permissions, screen share, hang-up cleanup, narrow screen, 3.1
  feature regression) on physical devices.
- Highest sustained RECEIVED resolution actually observed: NONE.
  No live call has been run in this environment, so no 4K/1440p
  result is claimed; the badge only ever displays resolutions a
  peer reported and confirmed under the two-report rule.

## Provider setup still required

Unchanged: homeserver in config.js for Matrix features; TURN_URLS /
TURN_SECRET for relay + relay-only mode; the Netlify Blobs-backed
functions deploy with the site. The Space's public share link still
shows the round-2 build — publishing the current preview there is
the owner's step in the Share UI.
