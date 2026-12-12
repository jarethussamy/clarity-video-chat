# Clarity Video Chat

High quality video chat in a single web page — no accounts, no downloads.

## Two ways to call

1. **Easy room (friends & family)** — Tap "Create my room" and Clarity gives you a room link on the open-source Jitsi Meet server (meet.jit.si). Send that link to anyone (Snapchat, text, anywhere), they tap it and join in their browser. No sign-up. This route is typically 720p–1080p.
2. **Max-quality 1-to-1 (direct WebRTC)** — For the best possible picture, Clarity can connect two browsers directly, peer to peer, with nothing in the middle recompressing the video:
   - Capture presets up to 4K / 60 fps
   - Codec preference AV1 → VP9 → VP8 → H.264
   - Send bitrate ceiling up to 40 Mbps, encoder set to maintain resolution
   - High-bitrate Opus audio
   - 4K screen sharing, snapshots, picture-in-picture
   - Live Stats: actual resolution, fps, codec, bitrate, jitter, packet loss, RTT and a 0–100 quality score
   - A Loopback test that runs your own camera over a real WebRTC connection so you can check quality before a call

## Contacts

The app includes a contact list (names, phone numbers, emails, Snapchat,
Instagram, notes). Contacts are stored **only in your browser on your
device** — never uploaded anywhere. Each contact gets a personal video
room link you can copy or send by text/email, plus one-tap call, text,
WhatsApp and social profile links. Export/import your list as JSON from
the Contacts section.

## Also in this repo

- `server/` — a zero-dependency **Node.js** WebSocket signaling server,
  so one-link peer-to-peer rooms can run on your own infrastructure
  instead of a public signaling cloud. Media never passes through it.
- `scripts/analyze_stats.py` — a **Python** analyzer for the stats JSON
  the app exports: bitrate, jitter, loss, RTT and a verdict on what
  limited a call.
- `native/bitrate_ladder.cpp` — a small **C++17** tool that prints the
  recommended send-bitrate ladder per codec (the same model the app
  uses for its send ceiling).
- `docs/ARCHITECTURE.md` — how the layers fit: libwebrtc (C++) in the
  browser, mediasoup/LiveKit as the self-host SFU path, Hugging Face
  models for the on-device AI background, GitHub as source of truth,
  GitLab mirror-ready (`.gitlab-ci.yml` publishes to GitLab Pages).

## Use it

Open `index.html` on any HTTPS hosting (Netlify, GitHub Pages, Cloudflare Pages, Vercel). Camera and microphone require HTTPS and a real device browser — if a link is opened inside an app like Snapchat and the camera does not start, open it in Chrome or Safari instead.

To put it on your home screen: Android Chrome menu → "Add to Home screen", or iPhone Safari Share → "Add to Home Screen".

## Open-source stack

Clarity itself is plain HTML/CSS/JavaScript using the browser's native WebRTC APIs — no build step, no dependencies. The wider open-source ecosystem it points to:

- Jitsi Meet / Jitsi Videobridge (Apache-2.0) — the easy server rooms
- LiveKit (Apache-2.0) — self-hosted SFU for group calls at full quality
- mediasoup (ISC), Pion (MIT), Janus, MediaMTX — SFU building blocks
- coturn (BSD) — TURN server for strict firewalls
- PeerJS (MIT) — WebRTC signaling

A fully self-hosted version (LiveKit + coturn on your own server) keeps every call on infrastructure you own; this page works today with zero setup.

## Honest limits

- Quality is capped by the weaker camera, browser, and connection of the two people on a call.
- 4K needs a 4K camera, a strong device, and roughly 25 Mbps upload.
- Strict firewalls can block direct peer-to-peer; the Jitsi room route is the fallback.

## License

MIT — see `LICENSE`.
