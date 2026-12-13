# Clarity Video Chat

Clarity is a mobile-friendly Preact app for private 1-to-1 WebRTC calls. Start a call, share its one-time link, then admit the guest. No Clarity account is needed on a public deployment. The separate Jitsi meeting option requires the room creator to sign in. Each host controls its own access policy.

## Try it locally

Use Node.js 22.14 or later. Run `npm ci` followed by `npm start` and open http://127.0.0.1:8080 in two tabs. Use headphones to prevent feedback. The Node service keeps temporary rooms in memory. An address on localhost only works on the same device.

- `npm test` runs the encryption, access-control, backup and video tests.
- `npm run lab` serves a local synthetic camera test at /lab.html on the same port. It needs a browser environment with usable WebRTC network paths. Run the 4K, 1440p, audio-only, code pairing and loopback checks. No physical camera is accessed by these fixtures. Lab assets are omitted by the normal build.
- `npm run build` produces dist. The Netlify build uses this command and deploys the room function, cleanup job and security headers with the site. Leave the publish directory set to dist. Deploy to a preview URL before production. Verify the site's Node runtime and function rate limit support.
- Plain static hosts have no room endpoint. Use Settings → Pair with codes on both devices or the Jitsi group option there. Use this version on both sides. The old base64 codes are incompatible.

## Video and audio

Auto requests up to 3840 × 2160 at 30 fps and allows browser adaptation. Choose 4K or QHD (2560 × 1440) at 30 or 60 fps for detail or motion. Data Saver targets 480p. A browser, device or encoder may deliver less. In Call quality check the camera, outgoing stream, incoming stream and the far browser's reported decoded size separately. Camera settings and upload ceilings do not guarantee an actual call resolution. Settings → Advanced offers a local WebCodecs comparison when supported. It encodes and decodes 16 synthetic frames per format. Its elapsed time includes setup and rendering. A live WebRTC call may use a different encoder.

The call screen supports microphone and camera controls, ephemeral chat, device switching, in-browser quality stats, and screen sharing where available. Some browser features including picture-in-picture, speaker selection and native background blur are capability-dependent. Native blur replaces the external model download and keeps third-party scripts off the call page.

## Hosting and relay setup

Netlify Functions use strongly consistent Netlify Blobs and conditional writes to reserve a single guest. The standalone Node service uses the same room logic. Terminate TLS in front of a standalone deployment, preserve the request host and forward the original scheme. Set origin and body-size limits at the proxy. Do not log request bodies. The older WebSocket example in server/signaling-server.js is unused by this build.

Set TURN_URLS to a comma-separated list of TURN URIs and TURN_SECRET to the matching coturn shared secret in server runtime environment variables. Example URIs are turn:relay.example.org:3478?transport=udp and turns:relay.example.org:443?transport=tcp. Never commit the secret. The server issues time-limited credentials. Configure relay quotas and restrict permitted destinations before exposing the service. Without a configured relay some calls across networks will fail. By default the app uses Google's public STUN service. NO_STUN=1 disables it for server-managed invitations.

## Before release

1. Verify a two-device connection over separate networks, including a relay-only network, Android Chrome and iPhone Safari. Check speaker playback, audio-only joining, chat, camera switching, screen sharing, interruptions and both hang-up paths.
2. Check one-time admission, expiration, decline, reused links, simultaneous guests, tampered packets, denied permissions and complete capture shutdown.
3. Compare safety codes separately. Verify decoded resolution on the far device, then reduce bandwidth. Confirm adaptive behavior, camera fallback and accurate labels. Do not advertise confirmed 4K until this has been measured.
4. Import an old contacts file and restore an encrypted backup. Contacts use origin-specific browser storage. Export before changing hosts or deleting browser data.

See [Architecture and privacy](docs/ARCHITECTURE.md). The software is MIT-licensed. Browser dependencies and font licenses ship in licenses.txt.
