import bcrypt from "bcryptjs";
import crypto from "crypto";
import { env } from "../config/config.js";

const BCRYPT_PREFIX = /^\$2[aby]\$\d{2}\$/;

export function isBcryptHash(value) {
  return typeof value === "string" && BCRYPT_PREFIX.test(value);
}

export async function hashPassword(password) {
  return bcrypt.hash(password, env.bcryptCost);
}

/**
 * Verify a password against either a bcrypt hash (current) or a legacy
 * plaintext value (pre-migration vaults). Returns whether the password matched
 * and whether the stored value should be rehashed.
 */
export async function verifyPassword(password, stored) {
  if (isBcryptHash(stored)) {
    return { valid: await bcrypt.compare(password, stored), needsRehash: false };
  }

  const provided = Buffer.from(String(password));
  const expected = Buffer.from(String(stored ?? ""));
  const valid =
    provided.length === expected.length &&
    crypto.timingSafeEqual(provided, expected);

  return { valid, needsRehash: valid };
}

export function generateRecoveryCodes(count = 8) {
  const codes = [];
  for (let i = 0; i < count; i++) {
    const raw = crypto.randomBytes(9).toString("base64url").toUpperCase();
    codes.push(`MV-${raw.slice(0, 6)}-${raw.slice(6, 12)}`);
  }
  return codes;
}

export async function hashRecoveryCode(code) {
  return bcrypt.hash(normalizeRecoveryCode(code), 10);
}

export function normalizeRecoveryCode(code) {
  return String(code || "").trim().toUpperCase().replace(/\s+/g, "");
}

/**
 * Compare a recovery code against bcrypt hashes. Returns the index of the
 * matching hash, or -1. Codes are compared against every hash so a wrong code
 * takes the same amount of work regardless of position.
 */
export async function verifyRecoveryCode(code, hashes = []) {
  const normalized = normalizeRecoveryCode(code);
  let match = -1;
  for (let i = 0; i < hashes.length; i++) {
    const ok = await bcrypt.compare(normalized, hashes[i]);
    if (ok && match === -1) match = i;
  }
  return match;
}
