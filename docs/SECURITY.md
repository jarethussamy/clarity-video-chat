# Clarity security model — actual algorithms, actual states

This document exists so no help text, badge or marketing line ever claims
more than the code does. If a line in the app disagrees with this file,
the app is wrong.

## What protects what

| Path | Mechanism | Notes |
| --- | --- | --- |
| Call media (1:1) | WebRTC DTLS-SRTP (browser-negotiated) | Cipher depends on browser negotiation; do NOT infer it from the invitation key. Safety code = both DTLS fingerprints, compared out-of-band. |
| In-call chat | WebRTC data channel (DTLS) | Ephemeral, never persisted, never copied to saved threads. |
| Call invitations / signaling payloads | AES-256-GCM, 256-bit key in the URL fragment, per-message 96-bit IV, AAD binds room/role/counter/type | Key never reaches any server. Host approval gates all relay. Tokens are random; only SHA-256 hashes are stored server-side. |
| TURN | coturn REST-style temporary credentials (1 h) minted server-side | TURN forwards encrypted packets only; it learns IPs and timing (metadata), never content or keys. |
| Saved messages (synced) | Matrix end-to-end encryption — **Megolm** (`m.megolm.v1.aes-sha2`), via matrix-js-sdk's Rust crypto | Megolm is NOT AES-GCM and is never described as such. Group sessions rotate per Matrix rules; device verification + SSSS backup are required before "recoverable" may be claimed. |
| Contact sync | Same Matrix E2EE, self-only room, encrypted events | See src/matrix/contact-sync.js. No names/numbers in room state, aliases, topics, pushes or analytics. |
| Local backups | Password-encrypted export: PBKDF2-HMAC-SHA256 (210k) + AES-256-GCM | Plain JSON export also exists and is labelled unencrypted. |
| On-device threads | Browser local storage | Not encrypted at rest by the app; protected only by the device lock. The UI says "on this device". |

## Identity — what is and isn't verified

- A phone number's format proves nothing about ownership.
- A matching name proves nothing.
- Possession of an invitation link proves nothing beyond possession.
- A contact becomes "linked" only when the other person accepts and the
  account binding is confirmed in the acceptance flow; "Verified" in a
  call requires the user to compare safety codes and tap "Codes match"
  for that call. If a later call's fingerprint differs from the saved
  verified fingerprint, the app warns and trust must be re-established
  (Reset trust in the contact).

## Strict AES-256 media mode (SFrame) — BLOCKED, exact gap

The policy asks for RFC 9605 SFrame with cipher suite
AES_256_GCM_SHA512_128 (0x0005) over RTCRtpScriptTransform encoded
frames, keys from an established authenticated key-management protocol.

Status: **not implemented, and the in-app toggle is disabled with this
explanation.** The gap, precisely:

1. The open-source `sframe` Rust crate implements the SFrame format, but
   there is no reviewed, maintained integration that wires it into
   browsers' RTCRtpScriptTransform pipelines across Chrome, Safari and
   Firefox with interoperable framing for VP8/VP9/AV1/H.264 payloads.
   Safari's encoded-transform support and codec-framing behaviour differ
   from Chromium's; a library existing is not an interoperable stack.
2. SFrame alone is not key management: the policy requires authenticated
   key agreement with per-call fresh material, sender separation, replay
   protection and rotation on membership/device change. No supported
   protocol library providing this for browser WebRTC encoded frames was
   validated in this environment; inventing one is explicitly out of
   bounds.
3. Until both are true, strict mode stays blocked. Standard calls remain
   available as a separate, explicit choice and are always DTLS-SRTP
   encrypted — there is no unencrypted route, and Jitsi is never
   presented as an encrypted fallback (it is a separate, external,
   clearly-labelled meeting service).

## Group calls

- Today: external Jitsi, labelled external, host sign-in and optional
  Jitsi E2EE explained, never implied active without verification.
- Designed, not built: LiveKit SFU with server-issued short-lived
  room-scoped grants + supported endpoint E2EE with authenticated key
  delivery and rotation (docs/GROUP_CALLS.md). The exact suite must be
  verified per sender/receiver before any AES-256 wording is used.

## Performance vs protection

Encryption is never reduced for speed. Under load the app reduces video
resolution or pauses captions first (see the adaptation policy). Local
search over 5,000 synthetic contacts and per-frame processing budgets are
targets in docs/TESTING.md — unmeasured on physical devices as of this
writing, and reported as such.
