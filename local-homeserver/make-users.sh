#!/usr/bin/env bash
# Create the synthetic test accounts used by the two-device acceptance
# flow: @alice:localhost and @bob:localhost. Passwords are throwaway
# local-test values, printed here so the tester can sign in — never
# reuse them anywhere else.
set -euo pipefail

register() {
  local user="$1" pass="$2"
  local nonce
  nonce=$(curl -s http://localhost:8008/_matrix/client/v3/register | python3 -c "import sys,json;print(json.load(sys.stdin).get('session',''))" || true)
  # UIAA-free local registration (verification disabled in setup.sh):
  curl -s -X POST http://localhost:8008/_matrix/client/v3/register \
    -H 'Content-Type: application/json' \
    -d "{\"username\":\"$user\",\"password\":\"$pass\",\"auth\":{\"type\":\"m.login.dummy\"}}" \
    | python3 -c "import sys,json; d=json.load(sys.stdin); print('$user', '->', d.get('user_id', d))" || true
}

register alice "alice-local-test-1"
register bob "bob-local-test-1"
echo "Sign in from Clarity on two browsers/devices as alice and bob."
echo "For a second Alice device, just sign in as alice again elsewhere."
