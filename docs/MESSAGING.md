# Saved messages — Matrix design, setup and honest limits

Clarity has three separate messaging surfaces. They are not the same thing
and the UI labels them differently on purpose:

| Surface | Where it lives | Lifetime | Encryption |
| --- | --- | --- | --- |
| "This call only" chat | The two browsers, over the WebRTC data channel | Deleted at hang-up | DTLS (WebRTC) |
| On-device threads | This browser's local storage, per contact | Until the user deletes them | Device storage only — anyone with the unlocked device can read them |
| Saved messages (synced) | A Matrix homeserver the user chooses | Account-based, multi-device | Matrix end-to-end encryption (Megolm), rooms created encrypted |

Guest call links never grant access to any inbox. A guest has no account
and no saved messages.

## How synced saved messages work (when configured)

- Client: `src/matrix/client.js`, a lazy-loaded wrapper over
  **matrix-js-sdk** using its supported Rust crypto backend. No custom
  cryptography, no plaintext fallback, no public room directory, no
  hardcoded credentials anywhere.
- Rooms are created **private and encrypted from the first event**
  (`m.megolm.v1.aes-sha2` in the creation state).
- Identity is bound to a contact only after the other person accepts the
  invitation and the devices are verified — a name alone never links an
  account (the app says "identity not verified" until then).
- Session restore uses the stored access token + device id. Secure key
  backup (SSSS) must be set up before the UI may describe history as
  recoverable; losing every device AND the recovery key means the
  encrypted history is gone. That is the design, and the sign-in screen
  says so before the user commits.
- Only one tab may own the crypto store (Web Lock / lease in the client
  module). Opening a second tab shows "messages are open in another tab".
- "Delivered" is shown only with recipient-device evidence from the
  server/SDK; read receipts and typing indicators are optional and off
  unless the user enables them.
- Reports: reporting a conversation sends the reported events (decrypted
  by the reporter's own client) to the homeserver's moderation tooling —
  the confirmation dialog states exactly which messages are included
  before anything is sent.
- Contact backups (JSON / password-encrypted export) are a separate
  system from chat keys and history. Restoring contacts never restores
  messages, and vice versa.

### What the homeserver still sees (metadata)

End-to-end encryption hides message content. A homeserver operator can
still see: account IDs, which accounts share a room, timestamps, message
sizes, device/IP connection logs, and media metadata. Push notifications
use generic text by default so content does not leak through the push
gateway. Choose a homeserver operator you trust, or self-host.

## Production prerequisites (before offering sign-in to users)

1. A Matrix homeserver (e.g. Synapse) on HTTPS with:
   - registration policy decided (open, token, or closed + admin invites),
   - `.well-known/matrix/client` served correctly,
   - TURN configured for the homeserver's own VoIP is NOT required —
     Clarity calls are direct WebRTC and do not use Matrix for media.
2. `VITE_MATRIX_HOMESERVER` set at deploy time; optionally
   `VITE_MATRIX_SDK_URL` pointing at a self-hosted matrix-js-sdk build.
3. Secure backup + cross-signing verified end-to-end with two accounts
   (acceptance path below).
4. A second-device recovery drill completed and timed.
5. Rate limits + media repo quotas set on the homeserver; abuse/report
   tooling (e.g. Mjolnir) in place if registration is open.

## Local development

```sh
npm run setup:matrix   # writes .env.local, checks the homeserver, prints next steps
```

Then follow the printed steps to run Synapse locally and register the two
throwaway accounts `alice` and `bob`.

## Acceptance path (must pass on real accounts before launch)

1. Alice invites Bob from a contact; Bob accepts; identities verified.
2. Alice sends a message while Bob is offline.
3. Bob reconnects, receives it exactly once (transaction ID reconciled
   with the server event ID — no duplicates after a retry).
4. Bob replies; both start a video call from the thread; they hang up and
   land back in the same thread, draft and scroll position intact.
5. Alice signs in on a second device, completes secure-backup recovery,
   and reads the history; a revoked device stops receiving new keys.
6. A third account, never invited, cannot read the room or its history.
7. Removing a member prevents them reading messages sent after removal.

Until every step passes against the production homeserver, the app must
keep synced messaging behind the "not configured / not verified" state —
which is exactly what the current build does when
`VITE_MATRIX_HOMESERVER` is empty.

## Status in this build

- On-device threads: **working** (drafts, scroll, states, replies,
  reactions, unread counts, search, mute, block — all local).
- Synced Matrix path: **code provided, not yet run** against a live
  homeserver in this environment; sign-in stays disabled until configured
  and the acceptance path passes.
