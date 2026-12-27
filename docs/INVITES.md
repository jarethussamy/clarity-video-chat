# One-use contact invitations

Replaces the generic homepage invitation for *contact linking*. Guest
call links are a separate, unchanged mechanism.

## Flow

1. Sender creates an invitation in the app. The backend
   (`netlify/functions/invites.js`, core in `server/invites.mjs`) stores
   only the SHA-256 hash of a random secret and returns `{id, secret,
   expiresAt}` once. Default lifetime 24 h (max 7 days).
2. The app builds `<app>/#invite=<id>.<secret>` — the secret lives in
   the URL fragment only, never in a query string, never in logs.
3. The recipient opens the link and sees an accept screen. Opening,
   previewing or fetching the link **never** consumes it: the function
   accepts POST only, and the read path (`peek`) does not mutate state.
4. Tapping Accept calls `claim` exactly once. A second claim returns
   409, an expired invite 410, a wrong secret 403. Creates and claim
   attempts are rate-limited per source (429).
5. A claim is a **request, not a link**. The sender's app shows the
   claimed account and the sender must confirm the binding before the
   contact becomes linked. A phone number alone never authenticates
   anyone, and sharing an invite never marks anyone as joined.

## Consistency note (honest limits)

The memory store used in tests is single-process and atomic. Netlify
Blobs (production) is strongly consistent per key for reads after
writes in the same region, but it is not a transactional
compare-and-swap: two claims racing inside the propagation window
could both observe "pending". The blast radius is bounded by step 5 —
a claim cannot link an account by itself; the sender confirms the
exact account before anything is linked. If stronger guarantees are
ever needed, move the claim to a store with CAS semantics and keep
this API.

## Tests

`tests/invites.test.mjs` — hash-only storage, peek-never-consumes,
single claim, conflict/forbidden/expired paths, cancel rules, rate
limit. Run with `npm test`.
