// Local Matrix development setup for Clarity saved messages.
//
// What this does (and only this):
//   1. Writes .env.local with a homeserver URL (default: a local Synapse at
//      http://localhost:8008) if the file does not already exist.
//   2. Checks whether that homeserver answers /.well-known/matrix/client.
//   3. Prints the exact commands to run Synapse locally and register the
//      two test accounts (alice / bob) used by the acceptance test in
//      docs/MESSAGING.md.
//
// It does NOT create accounts by itself: registration needs the homeserver
// admin's registration shared secret or open registration, which is a
// server-side decision this script must not fake. No credentials are
// generated or stored by this script.

import { writeFileSync, existsSync } from "node:fs";

const HS = process.env.MATRIX_HOMESERVER || "http://localhost:8008";
const envPath = new URL("../.env.local", import.meta.url).pathname;

if (!existsSync(envPath)) {
  writeFileSync(envPath, `VITE_MATRIX_HOMESERVER=${HS}\n`);
  console.log(`wrote .env.local with VITE_MATRIX_HOMESERVER=${HS}`);
} else {
  console.log(".env.local already exists — leaving it untouched");
}

let reachable = false;
try {
  const r = await fetch(`${HS}/.well-known/matrix/client`);
  reachable = r.ok;
} catch { /* not running */ }

console.log(reachable
  ? `homeserver at ${HS} is answering.`
  : `homeserver at ${HS} is NOT reachable yet.`);

console.log(`
Next steps (local development only):
  1. Run a homeserver, e.g. with Docker:
       docker run -d --name synapse -p 8008:8008 \\
         -e SYNAPSE_SERVER_NAME=localhost \\
         -e SYNAPSE_REPORT_STATS=no \\
         matrixdotorg/synapse:latest
     (generate its config first per the Synapse README; enable registration
      only on this throwaway local server)
  2. Register the two acceptance-test accounts:
       register_new_matrix_user -u alice -p '<choose>' -a -c homeserver.yaml ${HS}
       register_new_matrix_user -u bob   -p '<choose>' -a -c homeserver.yaml ${HS}
  3. Re-run: npm run setup:matrix   (this check should now pass)
  4. Walk the acceptance path in docs/MESSAGING.md (invite -> offline send
     -> reconnect -> reply -> call from thread -> return to thread).
`);
