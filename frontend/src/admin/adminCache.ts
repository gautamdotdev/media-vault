/**
 * In-memory cache for admin API reads.
 *
 * The admin console mounts and unmounts a panel on every tab switch, so a naive
 * data hook fired the same GETs repeatedly while the user bounced between
 * panels. This cache keeps the last successful response for a short time so a
 * revisit renders instantly and, within the TTL, makes no request at all.
 *
 * Deliberately memory-only (never localStorage/IndexedDB): admin responses
 * describe other users' vaults, and the admin token itself is memory-only too.
 * Signing out or reloading therefore drops every cached response.
 */

interface CacheEntry {
  data: unknown;
  updatedAt: number;
}

export const ADMIN_CACHE_DEFAULT_TTL = 60_000;

const entries = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<unknown>>();
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

export function subscribeAdminCache(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function adminCacheKey(name: string, deps: readonly unknown[] = []): string {
  return deps.length === 0 ? name : `${name}:${stableStringify(deps)}`;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(",")}}`;
}

export function readAdminCache<T>(key: string): { data: T; updatedAt: number } | null {
  const entry = entries.get(key);
  if (!entry) return null;
  return { data: entry.data as T, updatedAt: entry.updatedAt };
}

export function isAdminCacheStale(key: string, ttl = ADMIN_CACHE_DEFAULT_TTL): boolean {
  const entry = entries.get(key);
  if (!entry) return true;
  return Date.now() - entry.updatedAt > ttl;
}

export function writeAdminCache<T>(key: string, data: T): void {
  entries.set(key, { data, updatedAt: Date.now() });
  notify();
}

export function setAdminCache<T>(key: string, data: T): void {
  writeAdminCache(key, data);
}

export function clearAdminCache(keyPrefix?: string): void {
  if (!keyPrefix) {
    entries.clear();
    inflight.clear();
    notify();
    return;
  }
  for (const key of [...entries.keys()]) {
    if (key === keyPrefix || key.startsWith(`${keyPrefix}:`)) entries.delete(key);
  }
  for (const key of [...inflight.keys()]) {
    if (key === keyPrefix || key.startsWith(`${keyPrefix}:`)) inflight.delete(key);
  }
  notify();
}

export function getAdminCacheStats(): {
  entries: number;
  bytes: number;
  oldest: number | null;
} {
  let bytes = 0;
  let oldest: number | null = null;
  for (const entry of entries.values()) {
    try {
      bytes += JSON.stringify(entry.data).length;
    } catch {
      // Circular payloads cannot be measured; ignore their size.
    }
    if (oldest === null || entry.updatedAt < oldest) oldest = entry.updatedAt;
  }
  return { entries: entries.size, bytes, oldest };
}

/**
 * Run a loader at most once per key at a time. React StrictMode mounts effects
 * twice in development, and two panels can mount simultaneously; sharing the
 * promise avoids duplicate network requests for identical data.
 */
export function loadAdminData<T>(key: string, loader: () => Promise<T>): Promise<T> {
  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;

  const promise = loader()
    .then((data) => {
      writeAdminCache(key, data);
      return data;
    })
    .finally(() => {
      inflight.delete(key);
    });

  inflight.set(key, promise);
  return promise;
}
