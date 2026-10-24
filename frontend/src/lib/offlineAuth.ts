import { db } from "./db";

const ITERATIONS = 310_000;
const KEY_LENGTH_BITS = 256;

interface OfflineVerifier {
  salt: string;
  hash: string;
  iterations: number;
  createdAt: number;
}

function key(vaultId: string): string {
  return `offline-verifier:${vaultId}`;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<string> {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );

  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt,
      iterations,
      hash: "SHA-256",
    },
    material,
    KEY_LENGTH_BITS,
  );

  return toBase64(new Uint8Array(bits));
}

export async function saveOfflineVerifier(vaultId: string, password: string): Promise<void> {
  if (!globalThis.crypto?.subtle) return;

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, ITERATIONS);
  const verifier: OfflineVerifier = {
    salt: toBase64(salt),
    hash,
    iterations: ITERATIONS,
    createdAt: Date.now(),
  };

  await db.setSetting(key(vaultId), verifier);
}

export async function hasOfflineVerifier(vaultId: string): Promise<boolean> {
  return Boolean(await db.getSetting(key(vaultId)));
}

export async function verifyOfflinePassword(vaultId: string, password: string): Promise<boolean> {
  const verifier = (await db.getSetting(key(vaultId))) as OfflineVerifier | undefined;
  if (!verifier?.salt || !verifier?.hash || !globalThis.crypto?.subtle) return false;

  try {
    const derived = await derive(
      password,
      fromBase64(verifier.salt),
      verifier.iterations || ITERATIONS,
    );
    return derived === verifier.hash;
  } catch {
    return false;
  }
}

export async function clearOfflineVerifier(vaultId: string): Promise<void> {
  await db.setSetting(key(vaultId), null);
}
