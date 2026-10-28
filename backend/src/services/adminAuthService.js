import crypto from "crypto";
import { SignJWT, jwtVerify } from "jose";
import { env, features } from "../config/config.js";
import { AdminSession } from "../models/AdminSession.js";
import { Vault } from "../models/Vault.js";
import { AppError, featureNotConfigured } from "../utils/errors.js";
import { uuid } from "../utils/id.js";

const ISSUER = "media-vault";
const ADMIN_AUDIENCE = "media-vault-admin";
const REAUTH_AUDIENCE = "media-vault-admin-reauth";
const REAUTH_TTL_SECONDS = 60;

const adminKey = new TextEncoder().encode(
  crypto.createHash("sha256").update(`${env.sessionSecret}:admin:v1`).digest("hex"),
);

/**
 * An admin is either listed in ADMIN_VAULT_IDS or flagged `isAdmin` in the
 * database. The database path is asynchronous because it is read per request;
 * this keeps a demoted vault from keeping its existing admin session alive.
 */
export async function isAdminVault(vaultId) {
  if (!vaultId) return false;
  const id = String(vaultId);
  if (env.adminVaultIds.includes(id)) return true;
  return Boolean(
    await Vault.exists({ vaultId: id, isAdmin: true, destroyedAt: null }),
  );
}

export function assertAdminFeature() {
  if (!features.admin) throw featureNotConfigured("The admin console");
}

export async function assertAdminVault(vaultId) {
  assertAdminFeature();
  if (!(await isAdminVault(vaultId))) {
    throw new AppError("This vault is not an administrator", 403, "NOT_ADMIN");
  }
}

function hashJti(jti) {
  return crypto.createHash("sha256").update(String(jti)).digest("hex");
}

function idleExpiryFrom(now = Date.now()) {
  return new Date(now + env.adminSessionIdleMinutes * 60 * 1000);
}

function absoluteExpiryFrom(now = Date.now()) {
  return new Date(now + env.adminSessionMaxHours * 60 * 60 * 1000);
}

async function signAdminToken({ vaultId, jti, expiresAt, purpose = "admin" }) {
  const now = Math.floor(Date.now() / 1000);
  const exp = Math.floor(expiresAt.getTime() / 1000);
  return new SignJWT({ vaultId, purpose, jti })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(ISSUER)
    .setAudience(ADMIN_AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(exp)
    .sign(adminKey);
}

export async function createAdminSession(
  vault,
  { ip = null, userAgent = null, absoluteExpiresAt: absoluteOverride = null } = {},
) {
  await assertAdminVault(vault.vaultId);
  const now = Date.now();
  const jti = uuid();
  const absoluteExpiresAt = absoluteOverride || absoluteExpiryFrom(now);
  const idleExpiresAt = new Date(
    Math.min(idleExpiryFrom(now).getTime(), absoluteExpiresAt.getTime()),
  );

  await AdminSession.create({
    jtiHash: hashJti(jti),
    vaultId: vault.vaultId,
    idleExpiresAt,
    absoluteExpiresAt,
    ip,
    userAgent: userAgent ? String(userAgent).slice(0, 500) : null,
  });

  const token = await signAdminToken({ vaultId: vault.vaultId, jti, expiresAt: idleExpiresAt });
  return {
    token,
    expiresAt: idleExpiresAt.toISOString(),
    absoluteExpiresAt: absoluteExpiresAt.toISOString(),
    idleMinutes: env.adminSessionIdleMinutes,
    maxHours: env.adminSessionMaxHours,
    admin: { vaultId: vault.vaultId, name: vault.name },
  };
}

export async function verifyAdminSession(token, { touch = true } = {}) {
  if (!token) throw new AppError("Admin authentication required", 401, "ADMIN_AUTH_REQUIRED");
  let payload;
  try {
    ({ payload } = await jwtVerify(token, adminKey, {
      issuer: ISSUER,
      audience: ADMIN_AUDIENCE,
    }));
  } catch (error) {
    const code = error?.code === "ERR_JWT_EXPIRED" ? "ADMIN_SESSION_EXPIRED" : "ADMIN_TOKEN_INVALID";
    throw new AppError(
      code === "ADMIN_SESSION_EXPIRED"
        ? "Admin session expired. Sign in again."
        : "Invalid admin session.",
      401,
      code,
    );
  }

  if (
    payload.purpose !== "admin" ||
    !payload.jti ||
    !(await isAdminVault(payload.vaultId))
  ) {
    throw new AppError("Invalid admin session", 401, "ADMIN_TOKEN_INVALID");
  }

  const session = await AdminSession.findOne({ jtiHash: hashJti(payload.jti) });
  if (!session || session.revokedAt) {
    throw new AppError("Admin session was revoked. Sign in again.", 401, "ADMIN_SESSION_REVOKED");
  }
  const now = Date.now();
  if (new Date(session.absoluteExpiresAt).getTime() <= now) {
    throw new AppError("Admin session reached its maximum lifetime. Sign in again.", 401, "ADMIN_SESSION_EXPIRED");
  }
  if (new Date(session.idleExpiresAt).getTime() <= now) {
    throw new AppError("Admin session expired from inactivity. Sign in again.", 401, "ADMIN_SESSION_EXPIRED");
  }

  if (touch) {
    session.lastSeenAt = new Date(now);
    session.idleExpiresAt = new Date(
      Math.min(idleExpiryFrom(now).getTime(), new Date(session.absoluteExpiresAt).getTime()),
    );
    await session.save();
  }

  return { payload, session };
}

/**
 * Rotate the session on refresh: a new jti is minted and the old one revoked.
 * The absolute lifetime is preserved so refreshing cannot extend a session
 * indefinitely.
 */
export async function refreshAdminSession(session, { ip = null, userAgent = null } = {}) {
  const vault = await getAdminVault(session.vaultId);
  const created = await createAdminSession(vault, {
    ip,
    userAgent,
    absoluteExpiresAt: session.absoluteExpiresAt,
  });
  session.revokedAt = new Date();
  await session.save();
  return created;
}

export async function revokeAdminSession(session) {
  if (!session) return;
  session.revokedAt = new Date();
  await session.save();
}

export async function revokeAllAdminSessions(vaultId) {
  await AdminSession.updateMany(
    { vaultId, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  );
}

export async function createReauthToken(vaultId) {
  await assertAdminVault(vaultId);
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ vaultId, purpose: "admin-reauth" })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(ISSUER)
    .setAudience(REAUTH_AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(now + REAUTH_TTL_SECONDS)
    .sign(adminKey);
}

export async function verifyReauthToken(token, vaultId) {
  if (!token) {
    throw new AppError(
      "This action requires you to confirm your password again.",
      403,
      "REAUTH_REQUIRED",
    );
  }
  let payload;
  try {
    ({ payload } = await jwtVerify(token, adminKey, {
      issuer: ISSUER,
      audience: REAUTH_AUDIENCE,
    }));
  } catch {
    throw new AppError("Re-authentication expired. Confirm your password again.", 403, "REAUTH_REQUIRED");
  }
  if (payload.purpose !== "admin-reauth" || payload.vaultId !== vaultId) {
    throw new AppError("Invalid re-authentication token", 403, "REAUTH_REQUIRED");
  }
  return payload;
}

export async function getAdminVault(vaultId) {
  const vault = await Vault.findOne({ vaultId, destroyedAt: null });
  if (!vault) throw new AppError("Admin vault not found", 404, "VAULT_NOT_FOUND");
  return vault;
}

export { ADMIN_AUDIENCE, REAUTH_AUDIENCE, REAUTH_TTL_SECONDS };
