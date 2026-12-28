# Provider setup — exact owner steps (round 4)

Everything below is a deployment/owner action. The app ships with all
of it unconfigured and degrades honestly: no homeserver → "Messaging
is unavailable right now. You can still share a guest call link."

## 1. Matrix homeserver (messaging + contact sync)

The app needs ONE thing: the homeserver URL in `config.js`
(`window.CLARITY_CONFIG.homeserver`). Options:

- **Local test (free, your machine):** `local-homeserver/` in this
  repo — Docker + Synapse, synthetic Alice/Bob accounts. See
  docs/LOCAL_HOMESERVER.md.
- **Self-hosted (free software, your server costs):** Synapse
  (https://element-hq.github.io/synapse) on a small VPS with a real
  domain + HTTPS. Enable registration only as long as you need it, or
  keep it closed and create accounts with the admin API.
- **Hosted:** a managed Matrix provider (e.g. Element Server Suite /
  EMS or another host) — pricing is the provider's; the app only needs
  the resulting homeserver URL.

After setting it: sign-in, Create account, device verification,
contact sync and Matrix messaging light up with no code changes.

## 2. Sign-in providers (SSO)

If the homeserver advertises SSO (`m.login.sso`), the app shows the
provider buttons automatically — no app change. To offer it:

- Synapse: configure an OIDC provider in `homeserver.yaml`
  (`oidc_providers:` — Google, Apple, GitHub, or your own IdP) and
  restart. The redirect URL pattern Synapse prints in its docs must be
  registered with the IdP.
- The app handles the `?loginToken=` return and scrubs it from the
  URL. Nothing else to configure.

## 3. Phone-number sign-in (optional, paid)

Phone OTP is NOT built into plain Synapse. It requires a phone
identity provider in front of the homeserver (for example Matrix
Authentication Service with an SMS gateway such as Twilio, or a
hosted identity service). Costs are per-SMS at the gateway's rates —
there is no free tier worth relying on.

App contract (already implemented, dormant by default): set
`window.CLARITY_CONFIG.phoneProvider` to the provider endpoint URL.
The app then shows the phone flow (country code, validation, code
entry with autofill/paste, resend cooldown, attempt limits) and
exchanges the provider's assertion only through a login flow the
homeserver actually advertises (`m.login.jwt` or an
application-service login). If the server advertises neither, the app
says so instead of improvising. Leave `phoneProvider` unset to hide
phone sign-in entirely.

## 4. TURN (call quality through strict NATs)

Unchanged from DEPLOYMENT.md: run coturn (free) or use a hosted TURN
service (metered), then set `TURN_URLS` / `TURN_SECRET` in the Netlify
environment. Without it, calls are STUN-only and some networks will
fail to connect media — the app already says when a call is relayed
vs direct.

## 5. Netlify badge

The app reserves a strip above the bottom bar for the "Powered by
Netlify" badge, so no setting is required. If you prefer it gone:
Netlify dashboard → Site settings → look for the attribution/badge
option for your plan; the reserved strip simply stays empty.

## 6. GitHub Actions workflow

`.github/workflows/ci.yml` is in this repo's history as a local file:
the GitHub integration used to build these branches cannot create or
update workflow files (missing `workflows` permission — every attempt
fails at the git trees step). To enable Actions, add the file once via
the GitHub web UI (Create new file → paste from the copy kept with
this branch's working tree). GitLab CI (`.gitlab-ci.yml`) is committed
normally and runs the same checks.
