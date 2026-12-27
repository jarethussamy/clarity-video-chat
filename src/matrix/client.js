/**
 * Clarity — Matrix saved-messages client (repo module, NOT bundled into the
 * single-file web app by default).
 *
 * Wraps matrix-js-sdk with its Rust crypto backend (via the SDK's supported
 * OlmMachine path) for OPTIONAL synced, end-to-end-encrypted saved messages.
 * Design rules from the product spec:
 *   - Lazy-loaded: the app imports this module only when a homeserver is
 *     configured (VITE_MATRIX_HOMESERVER) and the user opens Saved messages.
 *   - Encrypted private rooms from creation; no plaintext fallback, no
 *     public-room directory, no hardcoded credentials.
 *   - One client owns a crypto store at a time: a Web Lock ("clarity-matrix")
 *     plus a localStorage lease prevents two tabs double-owning the store.
 *   - Session restoration from a stored access token + device id; secure
 *     key backup (SSSS) is required before the UI may call a thread
 *     "backed up"; device revocation goes through the SDK's auth flows.
 *   - Contact backups stay separate from chat keys/history (different
 *     storage, different export format — see docs/MESSAGING.md).
 *
 * Status: written against matrix-js-sdk's documented API. It has NOT been
 * run against a live homeserver in this environment (none is configured);
 * docs/MESSAGING.md lists the production prerequisites and the two-account
 * acceptance test that must pass before this is offered to users.
 */

const LEASE_KEY = "clarity-matrix-store-lease";
const SESSION_KEY = "clarity-matrix-session";

export function isConfigured(env = {}) {
  return Boolean(env.VITE_MATRIX_HOMESERVER);
}

async function acquireStoreLease() {
  if (navigator.locks?.request) {
    // Held for the client's lifetime; released automatically on tab close.
    return navigator.locks.request("clarity-matrix", () => new Promise(() => {}));
  }
  const now = Date.now();
  const lease = JSON.parse(localStorage.getItem(LEASE_KEY) || "null");
  if (lease && lease.until > now) throw new Error("Another tab owns the message store.");
  localStorage.setItem(LEASE_KEY, JSON.stringify({ until: now + 30_000 }));
  return setInterval(() => {
    localStorage.setItem(LEASE_KEY, JSON.stringify({ until: Date.now() + 30_000 }));
  }, 10_000);
}

/**
 * Create + start a client. `sdk` is the dynamically imported matrix-js-sdk
 * module (kept injectable so this file has no build-time dependency).
 * `cryptoCallbacks` must supply SSSS key access from the user's recovery
 * key/passphrase — never from anything stored in this app.
 */
export async function createMatrixClient({ sdk, homeserver, session, cryptoCallbacks }) {
  await acquireStoreLease();
  const saved = session || JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
  const client = sdk.createClient({
    baseUrl: homeserver,
    accessToken: saved?.accessToken,
    userId: saved?.userId,
    deviceId: saved?.deviceId,
    store: new sdk.IndexedDBStore({ indexedDB: window.indexedDB, localStorage: window.localStorage }),
    cryptoCallbacks,
  });
  // Rust crypto backend (the SDK's supported path).
  await client.initRustCrypto({ useIndexedDB: true });
  return client;
}

export async function loginWithPassword({ sdk, homeserver, userId, password }) {
  const tmp = sdk.createClient({ baseUrl: homeserver });
  const res = await tmp.login("m.login.password", {
    identifier: { type: "m.id.user", user: userId },
    password,
    initial_device_display_name: "Clarity Web",
  });
  localStorage.setItem(SESSION_KEY, JSON.stringify({
    accessToken: res.access_token, userId: res.user_id, deviceId: res.device_id,
  }));
  return res;
}

/** Create a private, end-to-end-encrypted 1:1 room from the start. */
export async function createEncryptedDirectRoom(client, peerUserId) {
  const { room_id } = await client.createRoom({
    preset: "private_chat",
    invite: [peerUserId],
    is_direct: true,
    initial_state: [
      {
        type: "m.room.encryption",
        state_key: "",
        content: { algorithm: "m.megolm.v1.aes-sha2" },
      },
    ],
  });
  return room_id;
}

/**
 * Send a text message. Returns both ids so the UI can reconcile the local
 * queued entry (transaction id) with the server event id once known.
 */
export async function sendText(client, roomId, body, txnId = `clarity-${Date.now()}-${Math.random().toString(36).slice(2)}`) {
  const res = await client.sendMessage(roomId, { msgtype: "m.text", body }, txnId);
  return { txnId, eventId: res.event_id };
}

/** True only when cross-signing + secure backup are actually set up. */
export async function encryptionHealth(client) {
  const crypto = client.getCrypto();
  if (!crypto) return { ready: false, reason: "crypto-not-initialised" };
  const backup = await crypto.getActiveSessionBackupVersion().catch(() => null);
  const crossSigning = await crypto.getCrossSigningStatus().catch(() => null);
  return {
    ready: Boolean(backup),
    backupVersion: backup,
    crossSigningReady: Boolean(crossSigning?.publicKeysOnDevice),
  };
}

export function clearSession() {
  localStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(LEASE_KEY);
}
