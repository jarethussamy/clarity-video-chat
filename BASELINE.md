# Baseline — recorded 2026-12-26 before the Messages/captions upgrade

- GitHub default branch (main) head: f52e345dfc817a28e989f5f6c87ef6610b646a16
  ("Merge pull request #1 from jarethussamy/feature/private-calls"), verified
  via the GitHub connector on 2026-12-26.
- This work dir is a byte copy of the branch staging that produced that
  commit (~/workspace/clarity-private-calls). The Muse Space
  "Clarity Video Chat — Preact Edition" matches the same build
  (index.html, 139,286 bytes in the branch export).
- Root package.json: name clarity-video-chat, version 2.0.0, type module,
  ONE dependency (@netlify/blobs ^8.1.0). NO test, build or lab scripts
  exist. There is NO tests/ directory and NO npm run lab in the repo —
  the README's "quality lab" refers to in-app Call quality features.
  This upgrade ADDS test/build/lab scripts rather than preserving
  existing ones; that gap is recorded here, not papered over.
- server/package.json: zero-dependency Node WebSocket signaling server
  (start script only).
- .gitlab-ci.yml: single Pages job (copies index.html + README.md).
  No GitHub Actions workflow exists yet.
- Netlify: netlify.toml publishes ".", build command npm install,
  functions dir netlify/functions (signaling.js + turn.js, Blobs-backed).
  Live-verified 2026-12-12 (full signaling loop via curl; /turn returns
  turn:false — TURN env vars not set).
- Toolchain in this environment: node v24.22.1, npm 10.9.4, g++ 13,
  cmake present. Emscripten (emcc) NOT installed — whisper.cpp WASM
  cannot be compiled here; native C++ builds can.
- Instruction for this round: NO deploy, NO push, NO paid services,
  NO mirror publishing. Work stays in this directory + the Muse Space
  preview until Jaret approves.

## CORRECTION (2026-12-26, discovered during the branch push)

The baseline above was taken from a local staging copy that turned out to be
INCOMPLETE. GitHub main f52e345 actually contains a modular source tree the
staging copy lacked: src/ (app.jsx, call.mjs, contacts.jsx, crypto.mjs,
media.mjs, quality.mjs, settings.jsx, ui.jsx, benchmark.mjs, app.css),
scripts/build.mjs + scripts/landscape.mjs + the repo's own scripts/lab.mjs
(a dist/ lab harness — a different file from this branch's adaptation lab,
which was renamed to scripts/adaptation-lab.mjs to avoid the collision),
tests/security.test.mjs + tests/lab.html + tests/lab.js + tests/fixtures.js,
netlify/functions/room.mjs + expire-rooms.mjs, a root package-lock.json, and
a root index.html of 139,286 bytes. So "no tests, no lab, no lockfile" was
wrong about the real repo; it described only the staging copy. The rounds 1–2
app work was built on the single-file artifact lineage, not on src/*.jsx —
porting it into the modular tree is a separate, undecided step. The branch
.gitlab-ci.yml was restored to main's version verbatim after this discovery;
CI additions from this branch live in docs/TESTING.md instead.
