import crypto from "crypto";
import { env } from "../config/config.js";
import { AppError } from "../utils/errors.js";

/**
 * AES-256-GCM helpers for Cloudinary credentials stored in MongoDB.
 *
 * - 12-byte random IV per encryption
 * - AAD is the StorageAccount key, so a ciphertext cannot be moved between accounts
 * - keyId lets us rotate STORAGE_ENCRYPTION_KEY (old key kept for decrypt only)
 */

const KEY_BYTES = 32;
const IV_BYTES = 12;

function decodeKey(raw) {
  if (!raw) return null;
  try {
    const buffer = Buffer.from(raw, "base64");
    return buffer.length === KEY_BYTES ? buffer : null;
  } catch {
    return null;
  }
}

function keyIdFor(key) {
  return crypto.createHash("sha256").update(key).digest("hex").slice(0, 8);
}

function loadKeys() {
  const current = decodeKey(env.storageEncryptionKey);
  const previous = decodeKey(env.storageEncryptionKeyPrevious);
  return { current, previous };
}

export function isEncryptionConfigured() {
  return Boolean(loadKeys().current);
}

export function requireEncryption() {
  const { current } = loadKeys();
  if (!current) {
    throw new AppError(
      "Adding storage accounts is disabled because STORAGE_ENCRYPTION_KEY is not configured. " +
        "Generate one with `openssl rand -base64 32` and set it in the server environment.",
      501,
      "FEATURE_NOT_CONFIGURED",
    );
  }
  return current;
}

export function currentKeyId() {
  const { current } = loadKeys();
  return current ? keyIdFor(current) : null;
}

export function encryptSecret(plain, aad = "") {
  const key = requireEncryption();
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(String(aad), "utf8"));
  const encrypted = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    keyId: keyIdFor(key),
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    data: encrypted.toString("base64"),
  };
}

export function decryptSecret(blob, aad = "") {
  if (!blob || !blob.data || !blob.iv || !blob.tag) {
    throw new AppError("Stored credential is missing or malformed", 500, "DECRYPT_FAILED");
  }
  const { current, previous } = loadKeys();
  const candidates = [current, previous].filter(Boolean);
  if (!candidates.length) {
    throw new AppError(
      "STORAGE_ENCRYPTION_KEY is not configured, so stored credentials cannot be read.",
      501,
      "FEATURE_NOT_CONFIGURED",
    );
  }

  for (const key of candidates) {
    try {
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(blob.iv, "base64"));
      decipher.setAAD(Buffer.from(String(aad), "utf8"));
      decipher.setAuthTag(Buffer.from(blob.tag, "base64"));
      const plain = Buffer.concat([
        decipher.update(Buffer.from(blob.data, "base64")),
        decipher.final(),
      ]);
      return plain.toString("utf8");
    } catch {
      // Try the previous key (rotation support), then fail safely.
    }
  }

  throw new AppError(
    "Stored credential could not be decrypted. Check STORAGE_ENCRYPTION_KEY.",
    500,
    "DECRYPT_FAILED",
  );
}

export function maskKey(apiKey) {
  const value = String(apiKey || "");
  return value.length <= 4 ? "••••" : `••••${value.slice(-4)}`;
}
