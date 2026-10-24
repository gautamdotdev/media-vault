# Remaining Tasks - Media Vault

## Completed Phases

✅ **Phase 0**: Fix API endpoint not found
- Fixed base URL resolver in `frontend/src/lib/api.ts`
- Fixed route mounting order and 404 handler in `backend/src/app.js`
- Added Vite proxy for `/api` in development
- Created `scripts/smoke.mjs` for endpoint testing
- Fixed Vercel configs for both frontend and backend

✅ **Phase 1**: Vercel configuration, CORS, environment
- Added CSP headers (Report-Only) to `frontend/vercel.json`
- Improved env validation with clear error messages in `backend/src/config/config.js`
- Added `FRONTEND_URL` to `.env.example`
- Dynamic CORS with preview deployment support in `backend/src/app.js`

✅ **Phase 2**: Sharing 'Selected Only' flow
- Backend: Validation for `sharedIds`, pruning on media delete/replace, filtering in public endpoints
- Frontend: Integrated ShareDrawer (slides over vault), Zustand persistence, visual badges, sticky bottom bar

✅ **Phase 3**: Uploads on Vercel
- `backend/src/controllers/uploadController.js`: validation, 500MB limit, 20MB single/chunk threshold, 6MB chunks, server-generated `media-vault/<vaultId>/<uuid>` public IDs, completion + delete endpoints
- `frontend/src/lib/upload/uploadEngine.ts`: chunked uploads with `X-Unique-Upload-Id`/`Content-Range`, p-queue concurrency (3 images / 1 video), p-retry, monotonic progress, speed/ETA, abort support
- `frontend/src/lib/upload/offlineUploadStore.ts`: Dexie-persisted blobs + `navigator.storage.persist()`
- `frontend/src/lib/cloudinaryUpload.ts`: compression, per-file progress, offline queue + resume
- `UploadView.tsx`: real stages (Queued/Preparing/Uploading/Saving/Saved), true bytes/speed/ETA
- Idempotent metadata save keyed on `cloudinaryPublicId`

✅ **Phase 4**: Security
- bcrypt hashing in create/access/update with lazy migration for plaintext vaults
- `express-rate-limit`: 300/15min general, 10/15min access, 30/15min sensitive
- Zod validation on all mutating routes (body/query/params)
- Server-issued JWT sessions (`jose`) with purposes `session` / `pending-biometric`; `requireSession` enforces auth on private + mutating endpoints
- Passwords removed from API responses and browser storage
- Offline unlock uses a PBKDF2 (310k iterations) verifier in IndexedDB
- `trust proxy` enabled for Vercel; JWT errors mapped to 401
- README updated: not end-to-end encrypted, media URLs are public

✅ **Phase 5**: Frontend State Management
- `frontend/src/lib/queryClient.ts`: TanStack Query with `networkMode: 'offlineFirst'` + IndexedDB query-cache persistence
- `frontend/src/stores/useVaultStore.ts`: Zustand store for theme, vaults map, known vaults, session tokens, selection, share drafts
- `frontend/src/components/vault/PendingOperationsIndicator.tsx`: badge + expandable list with retry/discard
- `frontend/src/App.tsx`: wrapped in `QueryClientProvider`, route wrapper now only passes `vaultId`
- `VaultInteriorView` split into `ShareDrawer`, `MediaGrid`, `SelectionBar`, `VaultToolbar`, `UploadView`, `VaultSettingsView`, `ConfirmDialog`, `mediaThumbs`; export logic in `useVaultExport`

✅ **Phase 6**: Server-Verified Biometrics (WebAuthn)
- `backend/src/models/BiometricCredential.js`: `vaultId`, `credentialId`, COSE `publicKey` (Buffer), `counter`, `transports`, `deviceName`, `deviceType`, `backedUp`
- `backend/src/models/WebAuthnChallenge.js`: per-vault challenge with 5-minute TTL index
- `Vault.security`: `biometricRequired`, `webauthnUserId`, `recoveryCodeHashes`, `failedAttempts`, `lockedUntil`; `status` + `pendingExpiresAt`
- `backend/src/controllers/biometricController.js`: SimpleWebAuthn v14 registration/authentication ceremonies, one-time recovery codes, device management, disable, lockout
- `backend/src/routes/biometricRoutes.js`: register options/verify (session), authenticate options/verify + recover (pending-biometric token), status/recovery-codes/delete (session)
- Session flow: password check → `pending-biometric` JWT (5 min) → WebAuthn assertion → full session; recovery code also completes the pending step
- Frontend `biometricService.ts` uses `@simplewebauthn/browser`
- `CreateVaultView`: biometric switch, inline registration, recovery-code display
- `AccessVaultView`: two-step unlock with biometric retry and recovery-code fallback
- `VaultSettingsView` + `SecuritySettings.tsx`: device list/removal, add device, regenerate codes, disable biometrics
- Safety: removing the last device or letting the setup window expire falls back to password-only; 5 failed attempts → 15-minute lockout

---

## Remaining Work

Everything planned is implemented. What's left is manual/production verification:

- Real-device WebAuthn ceremony (Touch ID / Windows Hello / Android) and the 15-minute lockout.
- A 300MB video upload over a throttled connection, plus offline queue/resume.
- Selected-only sharing end-to-end against the deployed backend.
- Deploy both apps and set `SESSION_SECRET`, `WEBAUTHN_RP_ID`, `WEBAUTHN_RP_NAME`, `VITE_API_BASE_URL`.

---

## Quick Start Commands

```bash
# Backend
cd backend && npm install && npm run dev

# Frontend (separate terminal)
cd frontend && npm install && npm run dev

# API smoke test (default backend port is 5000)
node scripts/smoke.mjs http://localhost:5000

# Typed build + lint
cd frontend && npx tsc -b && npm run build && npm run lint
```

---

## Testing Checklist (All Phases)

- [x] Phase 0: `node scripts/smoke.mjs` passes locally (health, access, public share, upload signing)
- [ ] Phase 2: Selected-only sharing works end-to-end (pick 3/10, public link shows 3, delete 1 → shows 2)
- [ ] Phase 3: 300MB video uploads in chunks on Slow 4G; offline upload resumes after reconnect
- [x] Phase 4: local smoke test — create/access/update/list/delete, bcrypt migration path covered by `verifyPassword`, no password in responses; rate-limit headers present
- [x] Phase 5: `npx tsc -b` + `npm run build` pass; PendingOperationsIndicator wired into `App.tsx`; `VaultInteriorView` split with behavior preserved
- [x] Phase 6: local smoke test — biometric vault returns `setupRequired` + recovery codes, registration options include challenge/rp, pending-token gating works, recovery code works once, last-device removal falls back to password
- [ ] Phase 6: real-device WebAuthn ceremony (Touch ID / Windows Hello / Android) and 15-minute lockout verified manually
- [ ] Deploy and verify all phases on Vercel (set `SESSION_SECRET`, `WEBAUTHN_RP_ID`, `WEBAUTHN_RP_NAME`)

---

## Notes

- All backend changes must maintain backward compatibility with existing vaults.
- Frontend changes should not break offline-first behavior.
- Each phase should be deployed and tested independently before moving to the next.
- Monitor Vercel function logs for cold start performance after Phases 3 and 6.
