# Round 4 — "Make the first conversation easy" (feature/first-conversation)

Status as of 2026-12-28. Branch only — production (`main`) is untouched.
Rollback: close/ignore this branch, or revert its merge later; Netlify
production keeps serving `main`. No data migration: every store, key
and backup format from rounds 1–3 is unchanged.

## Working (source-verified + repo checks green)

- Compact Add-by-number sheet shared by Messages / Calls / Contacts:
  phone field first with the country selector grouped inline, Name
  (optional) second, extension/label/notes under "More details",
  `inputMode="tel"`, sticky Save. Cancel / Escape / Android Back
  restores the originating tab with search query, drafts, scroll and
  focus via one nav-state snapshot; one history entry per modal.
- No-homeserver fallback copy is exactly: "Messaging is unavailable
  right now. You can still share a guest call link." — with a working
  guest-call action.
- Auth: Sign in / Create account / Continue as guest replace the
  technical settings. Registration is a real SDK attempt against the
  configured homeserver with generic errors and a plain
  registration-closed message; SSO buttons render only when the
  server advertises `m.login.sso`; the `?loginToken=` return is
  completed on load and scrubbed from the URL. SSO return URLs are
  built from the deployment app address (`appBaseUrl()`), never from
  the page's own URL. Display name / optional photo prompt after
  sign-in uses real `setDisplayName` / `uploadContent`.
- Phone sign-in UI renders ONLY when `CLARITY_CONFIG.phoneProvider`
  is set (validation, code autofill/paste, 30 s resend cooldown,
  5-attempt limit, honest failure when the homeserver advertises no
  compatible login flow). Dormant in the default config.
- QR invites: "My QR code" (fresh one-use invite; the QR encodes only
  the invite URL — no phone number, recovery key or session token;
  Copy link / Share / Revoke) and "Scan code" (BarcodeDetector camera
  where available, paste-link fallback, same recipient preview;
  scanning never claims — only Accept does).
- Messages: "Jump to latest", "Save note" wording, voice notes
  (MediaRecorder, cancel/preview/send, blobs in IndexedDB) and photo
  attach (10 MB limit stated) — Matrix upload when linked and signed
  in, otherwise stored locally and labeled not sent. Typing-indicator
  and read-receipt toggles, default off.
- Calls: "New video call" primary; Voice call / Group call / Join
  with link below; favorites; recent calls with direction indicators
  and Call back (always a fresh link). Quality / devices / diagnostics
  under Advanced. Voice calls request microphone only. Stage label
  reads "Waiting for <name>" until media connects.
- Returning: one-time notification setup offer after the first sent
  message or completed call (honest copy: no push server, so alerts
  only while the app is open/installed). Optional device-local app
  lock (SHA-256 PIN + salt, 5-attempt 60 s cooldown, WebAuthn where
  available; copy kept separate from Matrix recovery). Technical
  footer moved into Settings → About.
- Repo checks on this branch: `npm ci` clean (76 packages),
  `npm test` 45/45, `npm run build` OK, `npm run check` OK,
  `npm run lab:adaptation` OK, `build:vendor` regenerates
  matrix.js 1,299,466 B + WASM 4,926,729 B (byte-identical sizes to
  production), `build:icons` regenerates the icon set.
- CI: `.gitlab-ci.yml` now runs install/test/build/check/lab/vendor/
  icons on Node 24. `.github/workflows/ci.yml` updated to match but
  remains a LOCAL file — the GitHub integration cannot push workflow
  files (see docs/PROVIDERS.md §6).

## Blocked on owner/provider steps (exact steps in docs/PROVIDERS.md)

- Any real messaging/sync: set a homeserver in `config.js`
  (local Synapse kit in `local-homeserver/` for testing).
- SSO buttons: configure an OIDC provider on the homeserver.
- Phone sign-in: a phone identity provider (paid SMS) +
  `phoneProvider` config.
- TURN relay: coturn or hosted TURN + Netlify env vars.

## Untested (never run — do not read as passing)

- The five named regression flows (cancel-return from each tab,
  duplicate-format add, picker-declined manual add, canceled-share
  state, no-homeserver fallback) are implemented as mechanisms and
  source-checked; the sandbox has no JSDOM/browser harness for this
  single-file build, so they have NOT been executed.
- Alice/Bob encrypted exchange, offline reconnect delivery, second
  -device verification, third-account isolation (needs the local
  Synapse kit on a machine with Docker).
- SSO redirect round-trip, real account registration, phone-provider
  flow, Matrix voice/photo upload, camera QR scanning (QR generator
  exercised in Node only, not against a real decoder), WebAuthn
  unlock, two-device calls, TURN relaying.
- Physical Android / iPhone behavior of every round-4 surface.

## Known pre-existing note

The signaling token travels in a query string to its own issuer
(`sigGet`) — unchanged round-1–3 behavior, low severity,
defense-in-depth only; changing the signaling protocol was out of
scope for this round.
