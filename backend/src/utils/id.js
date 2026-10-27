import crypto from "crypto";

const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";

/** URL-safe short id without an extra dependency. */
export function nanoid(size = 12) {
  const bytes = crypto.randomBytes(size);
  let output = "";
  for (let index = 0; index < size; index += 1) {
    output += ALPHABET[bytes[index] % ALPHABET.length];
  }
  return output;
}

export function uuid() {
  return crypto.randomUUID();
}

export function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** Best-effort byte count from the legacy human-readable `size` string. */
export function parseSizeToBytes(size) {
  if (typeof size === "number" && Number.isFinite(size)) return size;
  const match = /^\s*([\d.]+)\s*(B|KB|MB|GB|TB)\s*$/i.exec(String(size || ""));
  if (!match) return null;
  const value = Number(match[1]);
  const unit = match[2].toUpperCase();
  const multiplier = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4 }[unit];
  return Number.isFinite(value) ? Math.round(value * multiplier) : null;
}
