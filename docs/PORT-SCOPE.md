# Port scope — rounds 1–2 features into the modular `src/` tree

Written 2026-12-26 after reading GitHub main `f52e345` directly (the local
staging copies were incomplete; see BASELINE.md correction). Branch under
review: `feature/messages-phone-contacts` (head `a2400dd9`).

## 1. What the repo actually is

- **Build**: `scripts/build.mjs` — esbuild bundles `src/app.jsx` (real JSX,
  Preact, `jsxImportSource: preact`) into `dist/app.js`, copies `public/`,
  fonts and `index.html` into `dist/`, generates `dist/lake.svg`.
- **Modules**: `src/app.jsx` (shell, Header/Lobby/Live/Preview), `src/call.mjs`
  (the `Call` class: signaling, AES-GCM invite boxing, manual C2/R2 pairing,
  safety code from DTLS fingerprints, stats monitor), `src/contacts.jsx`
  (contacts on `clarity-contacts-v1` with strict `clean()` validation,
  favorites, per-contact rooms, encrypted backups via `src/crypto.mjs`),
  `src/settings.jsx` (Settings, QualitySelector, Stats, in-call Chat),
  `src/quality.mjs` (profiles, codec ranking, `sampleVideo` stats sampling),
  `src/media.mjs`, `src/ui.jsx`, `src/app.css`.
- **Tests**: `tests/security.test.mjs` + a browser lab (`tests/lab.html`,
  `lab.js`, `fixtures.js`, driven by the repo's own `scripts/lab.mjs`).
- **Oddity to resolve first**: root `index.html` (139,286 B) still contains
  the OLD single-file UMD/HTM app inline, yet `build.mjs` copies it into
  `dist/` next to the bundle. Which one Netlify actually serves (root vs
  `dist/`, and whether `dist/index.html` loads `app.js` or runs the inline
  app) must be confirmed before any porting — otherwise work could land in
  a file production never executes.

## 2. Gap analysis (rounds 1–2 → modular tree)

| Feature | In modular tree today | Port effort |
| --- | --- | --- |
| Calls/Contacts tabs, Settings | Present (2 tabs + Settings modal; no Messages tab) | Small: add third tab |
| Contacts storage | `clarity-contacts-v1`, name REQUIRED, strict field cleaner | Medium: v2 migration (below) |
| Contacts v2 fields (linkedMatrixId, blocked, muted, phoneDisplay/Ext/Country, syncState, identityVerified, verifiedFingerprint) | Absent | Medium: extend `clean()`, versioned migration with v1 key preserved + restore, conflict preview |
| Phone entry (libphonenumber, country picker, E.164, ext) | Absent; phone is a free-text field | Small–medium: branch already has `src/phone/phone.mjs` (pure module, tested) — wire into `contacts.jsx` form |
| Contact Picker + vCard import + classification + Undo | Absent (JSON import/export exists) | Medium: branch has `src/contacts/vcard.mjs` (tested); UI = new import flow in `contacts.jsx` |
| Invites ("Invite to Clarity", share/SMS/copy) | Partial: per-contact rooms + share links exist in `ui.jsx` | Small: add generic invite action for unlinked contacts |
| Messages tab + on-device threads (drafts, scroll, queued/sent/failed, replies, reactions, unread, search, mute, block, pagination) | Absent (only ephemeral in-call Chat) | **Large**: new `src/messages.jsx` + thread storage module; must reuse contacts v2 ids |
| Adaptation policy (auto step-down/up, notice) | Partial: `call.mjs` samples `getStats` every 1.2 s and reports far-end size; `quality.mjs` has profiles + `sampleVideo`, but no automatic rung stepping | Medium: port `scripts/adaptation.mjs` controller into `call.mjs` monitor; decide 1.2 s vs 2 s sampling; surface notice in `app.jsx` |
| Bounded ICE restart (max 3, backoff) | Absent (disconnection handling exists, no restart cap found) | Small–medium in `call.mjs` |
| Security pill (Securing / Encrypted•unverified / Verified / Unavailable) + Codes-match + fingerprint trust on contact | Partial: safety code computed; no 4-state pill, no per-contact trust store | Medium: state derivation in `call.mjs`, pill in `app.jsx`, trust fields ride on contacts v2 |
| Matrix sign-in + synced threads | Absent entirely | **Large + external**: needs a homeserver; branch has `src/matrix/client.js` (unverified against a live server). Ship gated/disabled state first |
| Contact sync (Matrix self-room, tombstones) | Absent | Large; depends on Matrix landing; branch has `src/matrix/contact-sync.js` (pure logic tested) |
| Local captions (whisper WASM) | Absent | Large + build tooling: Emscripten in CI; branch has `captions/` sources + pinned model. Ship disabled-with-explanation state first (small) |
| SFrame strict mode | Absent | Stays **blocked** by design (docs/SECURITY.md); only work = disabled toggle + gap text in Settings (small) |
| Docs (MESSAGING/SECURITY/TESTING/GROUP_CALLS/CAPTIONS) | Already on the branch | Small: reconcile wording with modular reality |

## 3. Phases (each independently shippable to the branch)

- **Phase 0 — Ground truth (½ day).** Confirm what Netlify serves; run the
  repo's own build + `tests/security.test.mjs` + lab locally; record the
  result. Decide: port into `src/` (recommended) or keep single-file.
- **Phase 1 — Contacts v2 + phone (2–3 days).** Migration + new fields,
  phone wiring, Picker/vCard import UI, invites. Pure-module tests already
  exist on the branch; add migration tests beside `tests/security.test.mjs`.
- **Phase 2 — Messages (3–4 days).** `src/messages.jsx`, thread store,
  Messages tab, call-return-to-thread. Largest UI chunk; no backend.
- **Phase 3 — Call upgrades (2 days).** Adaptation controller, ICE restart
  bounds, security pill + trust. Needs a two-device test pass to verify.
- **Phase 4 — Honest placeholders (½ day).** Matrix/captions/sync UI in
  their disabled/gated states + SFrame blocked toggle, so nothing looks
  missing or fake while the backends don't exist.
- **Phase 5 — Backends (open-ended, separately scoped).** Homeserver +
  coturn/TURN first (both are infrastructure, not code), then Matrix
  threads/sync verification, then captions WASM via CI.

Total for phases 0–4: roughly **8–11 focused days**. Phase 5 is
infrastructure-dependent and should be scoped only after Phase 0.

## 4. Risks and decisions for Jaret

1. **Which app is production?** (Phase 0 answers this; blocks everything.)
2. **Name requirement**: modular `clean()` requires a contact name; the
   phone flow makes name optional (number is the label). Migration must
   relax this deliberately, not accidentally.
3. **Sampling interval**: modular monitor runs 1.2 s; the round-1 policy
   was tuned for 2 s. Keep 1.2 s and retune thresholds, or change to 2 s —
   pick one in Phase 3, don't blend.
4. **Two lineages of index.html**: after the port, the inline single-file
   app inside `index.html` should be retired or the file reduced to a
   shell — leaving both invites exactly the staging-copy confusion that
   caused the wrong baseline.
5. Nothing here merges to main or deploys; branch-only until Jaret says.
