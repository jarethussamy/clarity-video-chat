# Clarity architecture and privacy

## One-to-one setup

The host generates an independent authorization token and a random 256-bit invitation secret in the browser. Only a domain-separated proof goes to the relay. The server makes a random 128-bit room ID and enforces a ten-minute setup deadline. The full invitation carries the ID and secret in the URL fragment. The joining app removes that fragment from the address bar. Share the link only over a trusted channel.

The guest supplies the proof and a separate random role token. The server saves hashes of the role tokens and proof, the expiry, setup stage and encrypted packet. Conditional updates allow exactly one guest to claim a link. Only the host can advance a pending request to an offer. The server accepts one answer from the admitted guest. A decline closes the entire invitation. Clients request removal on connection or cancellation. Expired rooms are denied on read and an independent Netlify cleanup job runs every 15 minutes. The local Node process sweeps every minute.

The knock (name, nonce and capability hints), offer and answer are authenticated with AES-256-GCM. Each packet has a fresh 96-bit random IV. Additional authenticated data binds the protocol, room, stage and, for descriptions, guest nonce. ICE candidates are bundled with the session descriptions. Manual pairing carries the key and offer together and needs a confidential, authenticated delivery channel. Never share codes or invites publicly.

## Media and identity

WebRTC DTLS-SRTP protects audio, camera and screen video between endpoints. A WebRTC data channel carries chat, device flags and received video dimensions. No media server terminates this connection. TURN can relay encrypted packets. The server and network services can see metadata such as IP addresses, timing and traffic size. A direct peer can learn your network address. Browser storage and devices must be trusted. Anyone with the entire link can request entry. Host approval and matching fingerprint summaries help check the caller. Names and reported dimensions are self-asserted. Verify the displayed code over an independent trusted channel for sensitive calls. A compromised site serving malicious JavaScript, an exposed invite or endpoint recording is outside this protection. This code has not had an independent security audit.

Contact lists use the existing clarity-contacts-v1 local storage key and are readable by the current browser profile. Old JSON imports are supported. Encrypted exports derive an AES-256-GCM key using PBKDF2-SHA256 with 600000 iterations and a fresh salt. No recovery service exists. External Jitsi rooms are independent. Their host must sign in, and group end-to-end encryption must be enabled separately on supported devices.

## Engineering references

- [WebRTC security architecture](https://www.rfc-editor.org/rfc/rfc8827.html#section-6.5)
- [Jitsi encryption](https://jitsi.org/e2ee-in-jitsi/) and [host authentication](https://jitsi.org/blog/authentication-on-meet-jit-si/)
- [WebRTC TURN](https://webrtc.org/getting-started/turn-server)
- [Codec negotiation](https://developer.mozilla.org/en-US/docs/Web/API/RTCRtpTransceiver/setCodecPreferences) and [Media Capabilities](https://www.w3.org/TR/media-capabilities/)
- [AV1 in real-time calling](https://engineering.fb.com/2026/06/22/video-engineering/adopting-av1-for-real-time-communication-rtc-meta/)
- [Received dimensions](https://developer.mozilla.org/en-US/docs/Web/API/RTCInboundRtpStreamStats/frameWidth)
- [Web Crypto AES-GCM](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams)
- [Conditional writes](https://docs.netlify.com/build/data-and-storage/netlify-blobs/)
