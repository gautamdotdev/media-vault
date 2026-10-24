import { SignJWT, jwtVerify } from "jose";
import { env } from "../config/config.js";

const secret = new TextEncoder().encode(env.sessionSecret);
const ISSUER = "media-vault";
const AUDIENCE = "media-vault-client";

export const SESSION_TTL = "7d";
export const PENDING_TTL = "5m";
export const RECOVERY_TTL = "15m";

export async function createVaultToken(
  vaultId,
  { purpose = "session", ttl = SESSION_TTL, amr = ["pwd"] } = {},
) {
  const now = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({ vaultId, purpose, amr })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(ttl)
    .sign(secret);

  return {
    token,
    expiresAt: new Date((now + parseTtlSeconds(ttl)) * 1000).toISOString(),
    purpose,
  };
}

function parseTtlSeconds(ttl) {
  if (typeof ttl === "number") return ttl;
  const match = /^(\d+)([smhd])$/.exec(ttl);
  if (!match) return 7 * 24 * 60 * 60;
  const value = Number(match[1]);
  const unit = match[2];
  return value * { s: 1, m: 60, h: 3600, d: 86400 }[unit];
}

export async function verifyVaultToken(token, expectedPurpose = "session") {
  const { payload } = await jwtVerify(token, secret, {
    issuer: ISSUER,
    audience: AUDIENCE,
  });

  if (payload.purpose !== expectedPurpose) {
    const error = new Error("Invalid token purpose");
    error.statusCode = 401;
    throw error;
  }

  if (typeof payload.vaultId !== "string" || !payload.vaultId) {
    const error = new Error("Invalid token");
    error.statusCode = 401;
    throw error;
  }

  return payload;
}
