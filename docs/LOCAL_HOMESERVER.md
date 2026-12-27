# Local test homeserver + owner setup steps

## Run the two-device sync demo locally (no production services)

Prerequisite: Docker.

```bash
cd local-homeserver
./setup.sh        # generates config, enables throwaway registration, starts Synapse
./make-users.sh   # creates @alice:localhost and @bob:localhost
```

Then create `config.js` at the repo root from `config.example.js`:

```js
window.CLARITY_CONFIG = { homeserver: "http://localhost:8008" };
```

Serve the repo root over HTTP (e.g. `npx serve .` or the Netlify dev
server) and open Clarity in two different browsers (or a browser + a
phone on the same LAN using the machine's LAN address as homeserver).
Sign in as Alice in one and Bob in the other, verify devices, then run
the acceptance flow from docs/MESSAGING.md: import three contacts,
sync two, confirm the third stays local, edit offline, reconnect,
delete one and confirm it does not resurrect; Bob accepts an invite,
messages both ways, reload, call, return to the same draft.

Stop with `docker compose down`; wipe with `docker compose down -v`.

**Not yet run by the author of this kit in this environment** — there
is no Docker daemon in the build sandbox, so the kit is written
against Synapse's documented behavior and must be smoke-tested on the
first real run. Report what actually happens, not what the script
hopes.

## Production setup the owner must do (cannot be done in preview)

1. **Homeserver**: run or rent a Matrix homeserver (Synapse/Dendrite)
   on a real domain with HTTPS and federation as desired. Put its URL
   in `config.js` at deploy time. No secrets go in the frontend.
2. **Vendor bundle**: `npm run build:vendor` produces `vendor/` from
   the pinned devDependencies (matrix-js-sdk 45.4.0, crypto-wasm
   19.3.1). Commit `vendor/` — production has no build step for it.
3. **WASM MIME**: Netlify serves `.wasm` as `application/wasm` by
   default; if a custom host is used, confirm the MIME type and that
   `vendor/` is not cached immutably across deploys of a new SDK pin.
4. **TURN**: unchanged — coturn + `TURN_URLS`/`TURN_SECRET` Netlify env
   vars (see DEPLOYMENT.md). Still unconfigured in production.
5. **Netlify badge**: if the "Powered by Netlify" badge overlaps the
   bottom bar anywhere, first check Netlify site settings for the
   badge toggle; the app already reserves a dedicated strip above the
   navigation for it, so the badge has a home either way.
6. **Invites function**: deploys with the site (netlify/functions/
   invites.js) using the `clarity-invites` Blobs store; no env vars
   required. Blobs must be enabled on the site (it already is, for
   signaling).
