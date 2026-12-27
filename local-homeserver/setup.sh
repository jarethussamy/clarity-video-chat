#!/usr/bin/env bash
# Generate a Synapse config (first run only) and start the test server.
set -euo pipefail
cd "$(dirname "$0")"

if ! docker compose ps synapse >/dev/null 2>&1; then
  echo "Docker is required. Install Docker Desktop / Engine, then re-run."
  exit 1
fi

# Generate config into the named volume on first run.
docker compose run --rm synapse generate

# Open registration for LOCAL TESTING ONLY + sane local limits.
docker compose run --rm --entrypoint python3 synapse - <<'PY'
import re
p = "/data/homeserver.yaml"
s = open(p).read()
if "enable_registration:" not in s:
    s += "\nenable_registration: true\nenable_registration_without_verification: true\n"
open(p, "w").write(s)
print("registration enabled (local test only)")
PY

docker compose up -d
echo "Waiting for Synapse…"
for i in $(seq 1 30); do
  if curl -sf http://localhost:8008/_matrix/client/versions >/dev/null; then
    echo "Synapse is up: http://localhost:8008"
    echo "Point Clarity at it with config.js:  homeserver: \"http://localhost:8008\""
    exit 0
  fi
  sleep 2
done
echo "Synapse did not come up in time — check: docker compose logs synapse"
exit 1
