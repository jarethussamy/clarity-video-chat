# Testing — what is proven, what is simulated, what is untested

## Automated, runnable here

| Command | Proves |
| --- | --- |
| `npm ci` | Locked install of the one runtime dependency (@netlify/blobs) |
| `npm test` | Adaptation policy unit tests (node --test) |
| `npm run lab:adaptation` | Synthetic stats scenarios through the adaptation policy |
| `npm run check` | Static check of the single-file app: feature markers present, functions parse |
| Python analyzer | `python3 scripts/analyze_stats.py <export.json>` on an app stats export |
| Signaling server | `server/signaling-server.js` smoke test (two local WebSocket clients) |

## Proven live (2026-12-12, production Netlify)

- Signaling full loop via curl: create → request-join → pre-approval send
  rejected (403) → third join rejected (409) → approve → relay → end
  deletes room (404 after).
- `/turn` returns STUN config with `turn:false` (TURN not configured).

## Simulated / local only — never report these as device results

- App behaviour in the jsdom harness (mount, contacts migration, threads,
  crypto round-trips).
- Quality-lab scenarios (synthetic samples).
- Captions worker logic (no WASM module compiled in this environment).

## Untested — requires physical devices / services not yet configured

- Two real devices on the private-call path (any browser combination).
- Android Chrome and iPhone Safari specifics; Snapchat/Instagram in-app
  browser escape on a real phone.
- TURN relay (no coturn deployed), TURN/TLS 443 relay-only mode.
- Wi-Fi → cellular handover and ICE-restart recovery on a live call.
- Matrix acceptance path (docs/MESSAGING.md) — no homeserver configured.
- LiveKit group calling — not implemented; feature-flag design only.
- Captions on-device latency/CPU — no WASM build, no device benchmarks.
- Any 4K claim: nothing in this repo has decoded a real 3840×2160 call.

## Device test matrix to run before the next release

Two isolated browser profiles + a third unauthorized user; camera denied;
no microphone; audio-only join; relay-only ICE; network drop mid-call;
camera switch; screen-share start/stop; mobile keyboard over the call UI;
end-call cleanup (camera/mic indicators off); offline message retry
(exactly one copy after reconnect); expired invite; revoked device;
group removal; blocked contact; duplicate contact names.
