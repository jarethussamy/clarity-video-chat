# Group calling — LiveKit design (feature-flagged, NOT implemented)

Status: **design only.** Nothing in the current build routes group media
through LiveKit. Group calls today open Jitsi externally, labelled as
such. This document is the agreed shape for when group calling is built,
so nobody mistakes the design for a shipped feature.

## Shape

- Transport: LiveKit SFU (self-hosted or LiveKit Cloud), behind the
  feature flag `VITE_GROUP_CALLS=livekit`. When the flag is off or the
  token endpoint is unreachable, protected group mode is **refused with
  an explanation** — never silently downgraded.
- Grants: the server (a Netlify Function, like signaling) issues
  short-lived (≤10 min), room-scoped access tokens signed with
  `LIVEKIT_API_SECRET`. The secret never reaches the browser; the client
  receives only the token + `LIVEKIT_URL`.
- Media: simulcast + dynacast on, adaptive subscriptions; the active
  speaker and any shared screen are prioritised over thumbnails.
- E2EE: LiveKit's supported media E2EE with keys delivered over the
  encrypted Matrix room for the group (authenticated by device
  verification), rotated on membership change. If key delivery or
  verification is unavailable, protected mode refuses to start.
- Security states are shown separately and accurately:
  Messages (Matrix E2EE state) · Direct calls (DTLS + safety code) ·
  Group calls (Jitsi external / LiveKit protected / LiveKit unprotected).
  A private 1:1 call is NEVER moved into a group room automatically.

## Costs to expect (order of magnitude, verify before committing)

- LiveKit Cloud: usage-based per participant-minute; a self-hosted single
  node covers small groups for the price of one VPS plus bandwidth —
  group video egress dominates cost either way.
- TURN traffic (coturn): bandwidth-priced; relay-only calls for a
  1080p stream run roughly 1.5–2.5 Mbps each direction.
- Matrix homeserver: small VPS class for personal/family scale; media
  storage grows with attachments — set quotas from day one.
