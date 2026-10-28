/**
 * Admin session state.
 *
 * The admin token and the short-lived re-authentication token deliberately live
 * only in this module's closure. Nothing is written to localStorage,
 * sessionStorage, IndexedDB, cookies, Zustand persist or the TanStack query
 * cache. A full page refresh therefore destroys the session by design.
 */

import { clearAdminCache } from "./adminCache";

export interface AdminIdentity {
  vaultId: string;
  name: string;
}

export interface AdminSessionSnapshot {
  token: string | null;
  admin: AdminIdentity | null;
  expiresAt: string | null;
  absoluteExpiresAt: string | null;
  idleMinutes: number | null;
  maxHours: number | null;
  reauthToken: string | null;
  reauthExpiresAt: number | null;
  reauthTtlSeconds: number;
}

export interface AdminSessionInput {
  token: string;
  admin: AdminIdentity;
  expiresAt: string;
  absoluteExpiresAt: string;
  idleMinutes?: number;
  maxHours?: number;
  reauthTtlSeconds?: number;
}

const EMPTY_SESSION: AdminSessionSnapshot = Object.freeze({
  token: null,
  admin: null,
  expiresAt: null,
  absoluteExpiresAt: null,
  idleMinutes: null,
  maxHours: null,
  reauthToken: null,
  reauthExpiresAt: null,
  reauthTtlSeconds: 60,
});

let snapshot: AdminSessionSnapshot = EMPTY_SESSION;
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((listener) => listener());
}

export function subscribeAdminSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getAdminSnapshot(): AdminSessionSnapshot {
  return snapshot;
}

export function setAdminSession(input: AdminSessionInput): void {
  snapshot = Object.freeze({
    token: input.token,
    admin: input.admin,
    expiresAt: input.expiresAt,
    absoluteExpiresAt: input.absoluteExpiresAt,
    idleMinutes: input.idleMinutes ?? snapshot.idleMinutes,
    maxHours: input.maxHours ?? snapshot.maxHours,
    reauthToken: null,
    reauthExpiresAt: null,
    reauthTtlSeconds: input.reauthTtlSeconds ?? snapshot.reauthTtlSeconds,
  });
  emit();
}

export function clearAdminSession(options: { evictCaches?: boolean } = {}): void {
  snapshot = EMPTY_SESSION;
  clearAdminCache();
  emit();
  if (options.evictCaches !== false) {
    void evictAdminCaches();
  }
}

export function setReauthToken(token: string, ttlSeconds: number): void {
  snapshot = Object.freeze({
    ...snapshot,
    reauthToken: token,
    reauthExpiresAt: Date.now() + Math.max(1, ttlSeconds) * 1000,
    reauthTtlSeconds: ttlSeconds,
  });
  emit();
}

export function clearReauthToken(): void {
  if (!snapshot.reauthToken) return;
  snapshot = Object.freeze({
    ...snapshot,
    reauthToken: null,
    reauthExpiresAt: null,
  });
  emit();
}

export function getAdminToken(): string | null {
  if (!snapshot.token) return null;
  if (snapshot.expiresAt && Date.parse(snapshot.expiresAt) <= Date.now()) return null;
  return snapshot.token;
}

export function hasAdminSession(): boolean {
  return Boolean(getAdminToken());
}

export function getReauthToken(): string | null {
  if (!snapshot.reauthToken) return null;
  if (!snapshot.reauthExpiresAt || snapshot.reauthExpiresAt <= Date.now()) return null;
  return snapshot.reauthToken;
}

export function sessionExpiresAtMs(): number | null {
  if (!snapshot.expiresAt) return null;
  const value = Date.parse(snapshot.expiresAt);
  return Number.isFinite(value) ? value : null;
}

/**
 * Remove media/API caches that could otherwise keep admin-visible or
 * authenticated Cloudinary responses on disk after logout. The app shell cache
 * is intentionally preserved so the vault UI still loads offline.
 */
export async function evictAdminCaches(): Promise<void> {
  if (typeof caches === "undefined") return;
  try {
    const names = await caches.keys();
    const targets = names.filter((name) =>
      /media-vault-(cloudinary|media|api)/i.test(name) || /cloudinary/i.test(name),
    );
    await Promise.all(targets.map((name) => caches.delete(name)));
  } catch {
    // Cache storage can be unavailable (private mode, permissions). Logout must
    // never be blocked by cache cleanup.
  }
}
