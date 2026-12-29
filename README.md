# Media Vault

A private, installable media vault for photos and videos. Vaults are unlocked with a
Vault ID + password, with optional server-verified biometric unlock (WebAuthn) and
one-time recovery codes. Uploads go directly to Cloudinary, and the app keeps working
offline thanks to IndexedDB queues and a service worker.

## What is new in 2.0.0

- **Upload System v2** — durable server-side upload jobs, chunked direct-to-Cloudinary
  uploads, device-aware concurrency, silent retries, server verification/finalization,
  and a pending-jobs view. Set `VITE_UPLOAD_V2=false` to keep the legacy pipeline.
- **Archive instead of delete** — deleting media, clearing a vault, or destroying a
  vault moves media to an admin-only archive. Cloudinary assets are never destroyed;
  they are renamed to authenticated delivery.
- **Backup access requests** — a vault can request access; an admin approves a
  time-limited, optionally download-enabled grant. Admins can also restore items.
- **Multi-account Cloudinary storage pool** — keep the env account as `default`, add
  more accounts from the admin console, route uploads by capacity/priority/strategy,
  and migrate assets between accounts.
- **Admin console at `/admin`** — memory-only session, server-side revocation, idle and
  absolute timeouts, password re-auth for destructive actions, storage/vault/archive/
  request/grant/job/database/audit panels.
- **Soft vault destroy** — the vault document is retained with `destroyedAt`, sharing
  and biometrics are disabled, and media is archived.

## Stack

- **Frontend**: React + TypeScript + Vite, Tailwind, Zustand, TanStack Query, Dexie,
  `vite-plugin-pwa`
- **Backend**: Express (ESM), MongoDB/Mongoose, Cloudinary, Zod, bcrypt,
  `express-rate-limit`, `jose`, `@simplewebauthn/server`
- **Security**: AES-256-GCM for stored Cloudinary credentials; HS256 JWTs for vault,
  admin, and short-lived re-auth purposes

## Repository layout

```
backend/                Express API
  src/controllers/      vault, upload, uploadJob, archive, admin, biometric handlers
  src/models/           vaults, logs, biometrics, storage pool, upload jobs, archive,
                        archive requests/grants, admin sessions/audit, sweeper locks
  src/routes/           /api/vaults, /api/uploads, /api/uploads/jobs, /api/archive,
                        /api/admin, /api/internal, /api/biometric
  src/services/         storage router/accounts/migrations, upload jobs, archive,
                        sweeper, admin auth/audit, DB stats, crypto, Cloudinary client
  src/middleware/       auth, admin auth, validation, rate limits, errors
  scripts/              admin vault seed, legacy asset repair, maintenance tools
frontend/               React PWA
  src/admin/            memory-only admin console
  src/components/vault/ vault UI (upload, archive, toolbar, grid, share, settings...)
  src/lib/              API client, sessions, offline auth, upload engines, sync
  src/stores/           Zustand state
  src/hooks/            vault actions, export
scripts/smoke.mjs       API smoke test
scripts/no-destroy-check.mjs  CI guardrail: no Cloudinary destroy calls
```

## Environment

Backend (`backend/.env`) — required:

| Variable | Purpose |
| --- | --- |
| `MONGO_URI` | MongoDB connection string |
| `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` | Default (`default`) Cloudinary account |
| `FRONTEND_URL` | Allowed origin (e.g. `https://mediavault-cyan.vercel.app`) |
| `FRONTEND_URLS` | Optional comma-separated list of extra allowed origins |
| `SESSION_SECRET` | JWT signing secret — **required in production** (`openssl rand -base64 48`) |
| `BCRYPT_COST` | bcrypt cost, 10–15 (default 12) |
| `WEBAUTHN_RP_ID` | Relying party ID, e.g. `your-app.vercel.app` or `localhost` |
| `WEBAUTHN_RP_NAME` | Display name, e.g. `Media Vault` |

Optional v2 variables (none are required; missing values disable only the related feature):

| Variable | Default | Purpose |
| --- | --- | --- |
| `ADMIN_VAULT_IDS` | empty | Comma-separated vault IDs allowed to use `/admin`. Vaults with `isAdmin=true` in MongoDB are authorized too, so this list is only a bootstrap/fallback. |
| `FEATURE_UPLOAD_JOBS` / `FEATURE_ARCHIVE` / `FEATURE_ADMIN` | `true` | Feature flags. Admin no longer depends on `ADMIN_VAULT_IDS` being non-empty. |
| `STORAGE_ENCRYPTION_KEY` | empty | 32-byte base64 key for DB Cloudinary secrets (`openssl rand -base64 32`). Required to add accounts. |
| `STORAGE_ENCRYPTION_KEY_PREVIOUS` | empty | Decrypt-only previous key during rotation. |
| `ADMIN_SESSION_IDLE_MINUTES` / `ADMIN_SESSION_MAX_HOURS` | `20` / `8` | Admin idle and absolute session lifetimes. |
| `ADMIN_REQUIRE_BIOMETRIC` | `false` | Reserved; biometric admin step-up is not enforced in 2.0.0. |
| `ARCHIVE_ACCESS_MAX_DAYS` / `ARCHIVE_URL_TTL_SECONDS` | `365` / `600` | Grant duration cap and signed URL lifetime. |
| `UPLOAD_JOB_TTL_HOURS` | `168` | Incomplete upload-job retention (completed jobs: 30 days). |
| `CRON_SECRET` | empty | Secret for `/api/internal/sweep` (Vercel Cron or manual). |
| `ENABLE_INTERNAL_SWEEPER` | `false` | Run sweeps inside long-running Node/Docker. Keep off on Vercel. |
| `MONGO_STORAGE_LIMIT_BYTES` | empty | Optional plan limit shown in the admin database panel. |

Frontend (`frontend/.env`):

| Variable | Purpose |
| --- | --- |
| `VITE_API_BASE_URL` | Backend origin, e.g. `https://media-vault-api.vercel.app` |
| `VITE_UPLOAD_V2` | `true` by default; set to exactly `false` for the legacy upload pipeline |

A missing required variable must never be a silent failure: the API answers with
`{"code":"CONFIG_ERROR","problems":["..."]}` (with valid CORS headers) instead of
crashing the serverless function. A missing optional feature returns
`501 FEATURE_NOT_CONFIGURED`.

## Deployment (Vercel backend)

Set these in **Vercel → Backend project → Settings → Environment Variables**, scoped to
the **Production** environment, then redeploy:

`MONGO_URI`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`,
`SESSION_SECRET` (`openssl rand -base64 48`), `NODE_ENV=production`,
`FRONTEND_URL=https://mediavault-cyan.vercel.app`, and optionally extra origins in
`FRONTEND_URLS` (comma separated). For biometric unlock, `WEBAUTHN_RP_ID` must be the
frontend host, `mediavault-cyan.vercel.app`.

Optional: `ADMIN_VAULT_IDS`, `STORAGE_ENCRYPTION_KEY`, `CRON_SECRET`, and the timeout or
feature-flag overrides above.

Keep local and Vercel values in sync key-for-key so behaviour cannot drift: only
`FRONTEND_URL` and `WEBAUTHN_RP_ID` change (`http://localhost:5173` / `localhost` locally,
`https://mediavault-cyan.vercel.app` / `mediavault-cyan.vercel.app` in production). Every
other value can be copied verbatim from `backend/.env`, including a freshly generated
`STORAGE_ENCRYPTION_KEY` — generate it once and use the same key in both places, otherwise
storage accounts saved in MongoDB cannot be decrypted.

The frontend project needs `VITE_API_BASE_URL=https://media-vault-backend.vercel.app`
(origin only — no `/api` suffix) and `VITE_UPLOAD_V2=true`.
After deployment, the Admin Settings panel can set primary and secondary API server
URLs; requests fall back to the build-time `VITE_API_BASE_URL` when those servers
cannot be reached. Each configured backend must allow the frontend origin in its
`FRONTEND_URL` / `FRONTEND_URLS` CORS settings.
Admin Settings also controls API request limits and vault IDs exempt from
vault-scoped limits. Shared IP, unlock/recovery, and admin authentication limits
continue to apply to protect unauthenticated endpoints.

> Deploy the backend and frontend together. Upload signatures no longer include a
> separate `folder` parameter (the vault folder is part of `public_id`); an old cached
> frontend bundle would keep sending the removed field. After deploying, reload the PWA
> once so its service worker picks up the new build.

### Vercel Cron

Serverless instances do not run background timers. Add a Cron Job in the backend
project (every 5–15 minutes is reasonable) that calls:

```text
GET https://<backend>.vercel.app/api/internal/sweep
Authorization: Bearer <CRON_SECRET>
```

`POST` and `X-Cron-Secret` also work. Without `CRON_SECRET` the endpoint returns
`FEATURE_NOT_CONFIGURED`. Uploads are still finalized opportunistically by lazy sweeps
on upload API calls, but stalled jobs, archive moves, and migrations recover more slowly.

Verify a deployment with:

```bash
curl -s https://<backend>.vercel.app/api/health
# {"success":true,...,"configOk":true}

curl -si -X OPTIONS https://<backend>.vercel.app/api/vaults/access \
  -H 'Origin: https://mediavault-cyan.vercel.app' \
  -H 'Access-Control-Request-Method: POST' | grep -i access-control

curl -s https://<backend>.vercel.app/api/internal/sweep \
  -H 'Authorization: Bearer <CRON_SECRET>'
```

If the health check returns Vercel's plain-text `FUNCTION_INVOCATION_FAILED`, the
function is crashing at startup (bad env vars, or a Node runtime older than 20) and
browsers will report it as a CORS error.

### Do not add a catch-all rewrite

Vercel detects the Express app from `backend/index.js` and routes every request to it
with the original path intact. Adding

```json
{ "rewrites": [{ "source": "/(.*)", "destination": "/index.js" }] }
```

makes each request arrive as `POST /index.js`, so every API route 404s. `backend/vercel.json`
therefore contains no rewrites. If you see `"path":"/index.js"` or a `PATH_REWRITTEN`
error, that rewrite has been reintroduced.

## Admin console

Administrators are vaults, not separate accounts. A vault becomes an admin when either:

1. its ID is listed in `ADMIN_VAULT_IDS`, or
2. its `isAdmin` flag is `true` in MongoDB.

The second option needs no redeploy, so prefer it in production. The seed script manages it:

```bash
cd backend

# One-time: create the gitignored credential list from the template
node scripts/seedAdminVaults.js --init
# edit scripts/adminVaults.json (vaultId, name, password)

npm run admin:vaults:list     # show IDs, passwords and current DB state
npm run admin:vaults          # create or update every listed vault as an admin
npm run admin:vaults -- --dry-run
npm run admin:vaults -- --revoke VAULT-AAAA-BBBB
```

Passwords are hashed with bcrypt before they reach MongoDB — the database never stores
plaintext. `scripts/adminVaults.json` is gitignored and is the only place the plaintext
lives; `scripts/adminVaults.example.json` documents the format. Re-running the script is
idempotent, re-hashes a rotated password, promotes an existing vault, and clears any
login lockout.

Then:

1. Open `/admin` and sign in with that vault's ID and password.
2. The admin token is held only in JavaScript memory. Refreshing the page logs you out
   by design. The server records a revocable `AdminSession`; idle and absolute timeouts
   apply, and the client rotates the session before the idle expiry.
3. Destructive actions (storage account changes, migrations, vault pin/destroy, archive
   restore, request decisions, grant revocation, cleanup) ask for the password again and
   use a 60-second re-auth token.
4. Add extra Cloudinary accounts only after setting `STORAGE_ENCRYPTION_KEY`. The env
   account remains `default` and can never be removed or disabled.
5. `ADMIN_REQUIRE_BIOMETRIC` is accepted but **not enforced** in 2.0.0.

## Archive and restore

- Deleting media, clearing all media, or destroying a vault moves items to
  `ArchivedMedia`; the Cloudinary asset is renamed from `upload` to `authenticated`.
- The vault sees only its live media. It can request backup access from Settings →
  Backup archive (or `/vault/:vaultId/archive`).
- An admin approves the request with an optional item scope, view/download flags, and a
  duration. Access URLs are signed and short-lived; grant scope is applied before
  pagination.
- Admins can view/download archived items and restore them into a live vault.
- No first-party code destroys Cloudinary assets. `POST /api/uploads/delete` returns
  `410 DESTROY_DISABLED`; run `node scripts/no-destroy-check.mjs` in CI.

## Local development

```bash
# backend
cd backend && npm install && npm run dev

# frontend (separate terminal)
cd frontend && npm install && npm run dev
```

The Vite dev server proxies `/api` to `http://localhost:5000`.

Keep the ports consistent: `backend/.env` must contain `PORT=5000` and
`frontend/.env` must contain `VITE_API_BASE_URL=http://localhost:5000`. If the
frontend points at another port or another project, requests return
`API endpoint not found` even though the backend is healthy.

For local admin testing, either add a vault ID to `ADMIN_VAULT_IDS` or run
`npm run admin:vaults` to flag one in the database, then open
`http://localhost:5173/admin`.

If an upload fails with `Invalid Signature ... folder=undefined`, the browser is running
a cached PWA bundle from before the signature fix. Open DevTools → Application → Service
Workers → Unregister, then Storage → Clear site data, and hard-reload twice. Current
builds reload themselves when a new service worker takes over, so this only affects
clients installed before that change.

## Docker

```bash
cd backend
docker compose pull
docker compose up -d
```

Compose pulls `makwanagautam/media-vault-server:latest` and starts it on port `5001`,
maps `5001:5001`, enables the internal
sweeper, and healthchecks `GET /health`. If you run multiple replicas, the
`SweeperLock` lease prevents duplicate sweeps.

## Security model

- Passwords are hashed with bcrypt. Legacy plaintext vaults are upgraded on first
  successful unlock.
- Passwords are never returned by the API and are not stored in browser storage.
  Offline unlock uses a PBKDF2 verifier (310k iterations) kept in IndexedDB.
- Mutating and private endpoints require a short-lived, server-issued JWT session.
- Biometric vaults use a two-step unlock: password first, then a server-verified
  WebAuthn assertion (or a one-time recovery code).
- `/api/vaults/access` is rate limited, and five failed attempts lock the vault for
  15 minutes.
- Admin sessions are memory-only, server-revocable, idle/absolute-timeout bounded, and
  step-up protected for destructive actions.
- Stored Cloudinary secrets are AES-256-GCM encrypted with the account key as AAD and
  are never returned by the API.
- **Not end-to-end encrypted.** Live media is hosted on Cloudinary and its URLs are
  accessible to anyone who has the link. Archived media uses authenticated delivery and
  short-lived signed URLs. Treat Vault IDs, passwords, and share links as secrets.

## Sharing

A vault can expose a read-only public link. Sharing can cover the full vault or only
selected media; selected IDs are filtered server-side so unshared items never appear
in public responses. Destroying a vault disables its share link.

## Testing

```bash
node scripts/no-destroy-check.mjs
node scripts/smoke.mjs http://localhost:5000
cd frontend && npx tsc -b && npm run build
```

The smoke script covers health, auth rejection, public share 404, legacy upload signing,
and create → sign → soft-delete. Upload v2, archive, and admin flows have additional
manual/smoke coverage described in `PROJECT_DETAILS.md` §30.
