# Clarity architecture — how the pieces fit

Clarity is deliberately layered. The hosted page you use today is layer 1;
the repo also carries the pieces for layers 2–3 so the app can grow onto
infrastructure you own without a rewrite.

## Layer 1 — the browser app (what runs today)

- **Video engine: libwebrtc (C++).** Every modern browser's WebRTC stack is
  Google's C++ libwebrtc. Clarity drives it through the standard
  `RTCPeerConnection` API with quality-first settings: capture up to 4K/60,
  codec preference AV1 → VP9 → VP8 → H.264, a send ceiling up to 40 Mbps,
  `degradationPreference: maintain-resolution`, high-bitrate Opus.
- **1-to-1 calls are direct peer-to-peer.** No server touches the media, so
  nothing recompresses or caps it. Signaling (exchanging the connection
  setup) happens by invite/reply codes, or via the Node.js server in
  `server/` when self-hosted.
- **Easy rooms ride Jitsi Meet** (open source, Apache-2.0) for zero-friction
  group calls at ~720p–1080p.
- **AI background blur (experimental)** runs a Hugging Face model entirely
  on-device via Transformers.js (ONNX Runtime, WASM/WebGPU). Nothing is
  sent to a server; the first use downloads the model (~40 MB) from the
  Hugging Face Hub and the browser caches it.
- **Contacts live in the browser** (localStorage). Phone numbers, emails
  and socials never leave the device; export/import is a local JSON file.

## Layer 2 — your own signaling (Node.js)

`server/signaling-server.js` is a zero-dependency Node.js WebSocket server
that relays only SDP offers/answers and ICE candidates between two
browsers in a named room. Media still flows directly between browsers.
Run it behind HTTPS/WSS on any small VPS:

```bash
cd server && npm start        # PORT env var, default 8080
```

## Layer 3 — self-hosted group calls (the SFU step)

When group calls need the same quality discipline as 1-to-1, add a
**forwarding SFU — never a transcoding MCU** (an MCU decodes, mixes and
re-encodes, which softens every picture; an SFU forwards the original
encode and lets each viewer receive the simulcast/SVC layer they can
handle). The two serious open-source options:

- **mediasoup** (ISC) — a C++ media core exposed as a Node.js library.
  Maximum control, minimal product: it ships no signaling, rooms or SDK
  polish, so you build those (layer 2 above is exactly that shape).
- **LiveKit** (Apache-2.0) — a complete Go platform built on Pion, with
  SDKs, recording and an Agents framework. Faster to ship.

Both forward AV1/VP9 SVC and simulcast; both pair with **coturn** (BSD)
for TURN relay on strict firewalls.

## Where Python fits

- `scripts/analyze_stats.py` — analyzes the stats JSON the app exports
  (bitrate, jitter, loss, RTT, quality score) and prints a verdict on what
  limited a call.
- **Roadmap:** LiveKit Agents are Python (or Node.js) programs that join a
  room as a participant. The planned agent runs Hugging Face Whisper for
  live captions — intelligence added as a participant, without touching
  the media path.

## Tooling map (what each named technology actually does here)

| Technology | Role in Clarity |
| --- | --- |
| C++ (libwebrtc, mediasoup core) | The video engine itself, in-browser today and in the self-host SFU |
| Node.js | Signaling server (layer 2); mediasoup's control API (layer 3) |
| Python | Stats analysis now; AI room agents (captions) on the roadmap |
| Hugging Face | On-device AI background (Transformers.js + Hub models); Whisper for future captions |
| GitHub | Source of truth; Netlify auto-deploys `main` |
| GitLab | Mirror-ready: `.gitlab-ci.yml` publishes the same site to GitLab Pages |

## The one rule that protects quality

At every layer: **forward, never transcode.** The moment a middlebox
re-encodes the video, the quality ceiling drops to whatever that box
chooses — which is why 1-to-1 stays peer-to-peer and the group path is an
SFU.
