# Media Vault

A private, installable media vault for photos and videos. Vaults are unlocked with a
Vault ID + password, with optional server-verified biometric unlock (WebAuthn) and
one-time recovery codes. Uploads go directly to Cloudinary, and the app keeps working
offline thanks to IndexedDB queues and a service worker.

## Stack

- **Frontend**: React + TypeScript + Vite, Tailwind, Zustand, TanStack Query, Dexie, `vite-plugin-pwa`
- **Backend**: Express (ESM), MongoDB/Mongoose, Cloudinary, Zod, bcrypt, `express-rate-limit`, `jose`, `@simplewebauthn/server`

## Repository layout

```
backend/                Express API
  src/controllers/      vault, upload, biometric handlers
  src/models/           Vault, BiometricCredential, WebAuthnChallenge
  src/routes/           /api/vaults, /api/uploads, /api/biometric
  src/middleware/       auth, validation, rate limits, errors
frontend/               React PWA
  src/components/vault/ vault UI (toolbar, grid, share drawer, settings...)
  src/lib/              API client, sessions, offline auth, upload engine, sync
  src/stores/           Zustand state
  src/hooks/            vault actions, export
scripts/smoke.mjs       API smoke test
```

## Environment

Backend (`backend/.env`):

| Variable | Purpose |
| --- | --- |
| `MONGO_URI` | MongoDB connection string |
| `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` | Cloudinary credentials |
| `FRONTEND_URL` | Allowed origin (e.g. `https://mediavault-cyan.vercel.app`) |
| `FRONTEND_URLS` | Optional comma-separated list of extra allowed origins |
| `SESSION_SECRET` | JWT signing secret — **required in production** (`openssl rand -base64 48`) |
| `BCRYPT_COST` | bcrypt cost, 10–15 (default 12) |
| `WEBAUTHN_RP_ID` | Relying party ID, e.g. `your-app.vercel.app` or `localhost` |
| `WEBAUTHN_RP_NAME` | Display name, e.g. `Media Vault` |

Frontend (`frontend/.env`):

| Variable | Purpose |
| --- | --- |
| `VITE_API_BASE_URL` | Backend origin, e.g. `https://media-vault-api.vercel.app` |

## Deployment (Vercel backend)

Set these in **Vercel → Backend project → Settings → Environment Variables**, scoped to
the **Production** environment, then redeploy:

`MONGO_URI`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`,
`SESSION_SECRET` (`openssl rand -base64 48`), `NODE_ENV=production`,
`FRONTEND_URL=https://mediavault-cyan.vercel.app`, and optionally extra origins in
`FRONTEND_URLS` (comma separated). For biometric unlock, `WEBAUTHN_RP_ID` must be the
frontend host, `mediavault-cyan.vercel.app`.

A missing variable must never be a silent failure: the API answers with
`{"code":"CONFIG_ERROR","problems":["..."]}` (with valid CORS headers) instead of
crashing the serverless function. Verify a deployment with:

```bash
curl -s https://<backend>.vercel.app/api/health
# {"success":true,...,"configOk":true}

curl -si -X OPTIONS https://<backend>.vercel.app/api/vaults/access \
  -H 'Origin: https://mediavault-cyan.vercel.app' \
  -H 'Access-Control-Request-Method: POST' | grep -i access-control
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
- **Not end-to-end encrypted.** Media is hosted on Cloudinary and its URLs are
  accessible to anyone who has the link. Treat Vault IDs, passwords, and share links
  as secrets.

## Sharing

A vault can expose a read-only public link. Sharing can cover the full vault or only
selected media; selected IDs are filtered server-side so unshared items never appear
in public responses.

## Testing

```bash
node scripts/smoke.mjs http://localhost:5000
cd frontend && npx tsc -b && npm run build
```
