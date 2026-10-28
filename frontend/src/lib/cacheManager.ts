/**
 * Cache inspection and cleanup shared by the vault settings and the admin
 * console.
 *
 * Two rules shape this module:
 *  - Clearing cache must never silently delete data the user still needs, so
 *    pending uploads, vault records and signed-in sessions are preserved.
 *  - A "hard reload" should actually produce a fresh client, not just call
 *    location.reload() while a service worker serves the old bundle.
 */

const PRECACHE_PREFIX = "workbox-precache";
const SESSION_PREFIX = "media-vault-session:";
const STORE_KEY = "media-vault-store";
const ADMIN_PREFIX = "media-vault-admin";

export interface CacheBucket {
  name: string;
  entries: number;
  /** Precache holds the app shell and is kept unless a full reset is asked for. */
  appShell: boolean;
}

export interface CacheReport {
  supported: boolean;
  buckets: CacheBucket[];
  cacheEntries: number;
  localStorageBytes: number;
  usageBytes: number | null;
  quotaBytes: number | null;
  persisted: boolean | null;
  serviceWorkerControlled: boolean;
}

function byteLength(value: string | null): number {
  if (!value) return 0;
  try {
    return new Blob([value]).size;
  } catch {
    return value.length;
  }
}

export async function getCacheReport(): Promise<CacheReport> {
  const buckets: CacheBucket[] = [];

  if (typeof caches !== "undefined") {
    try {
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        buckets.push({
          name,
          entries: (await cache.keys()).length,
          appShell: name.startsWith(PRECACHE_PREFIX),
        });
      }
    } catch {
      // Cache storage is unavailable in some private modes.
    }
  }

  let localStorageBytes = 0;
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i) || "";
      localStorageBytes += byteLength(key) + byteLength(window.localStorage.getItem(key));
    }
  } catch {
    // Ignore strict privacy modes.
  }

  let usageBytes: number | null = null;
  let quotaBytes: number | null = null;
  let persisted: boolean | null = null;
  try {
    if (navigator.storage?.estimate) {
      const estimate = await navigator.storage.estimate();
      usageBytes = typeof estimate.usage === "number" ? estimate.usage : null;
      quotaBytes = typeof estimate.quota === "number" ? estimate.quota : null;
    }
    if (navigator.storage?.persisted) {
      persisted = await navigator.storage.persisted();
    }
  } catch {
    // Optional API.
  }

  return {
    supported: typeof caches !== "undefined",
    buckets: buckets.sort((a, b) => b.entries - a.entries),
    cacheEntries: buckets.reduce((sum, bucket) => sum + bucket.entries, 0),
    localStorageBytes,
    usageBytes,
    quotaBytes,
    persisted,
    serviceWorkerControlled:
      typeof navigator !== "undefined" && Boolean(navigator.serviceWorker?.controller),
  };
}

export interface ClearOptions {
  /** Also drop the precached app shell; the next visit re-downloads everything. */
  includeAppShell?: boolean;
  /** Drop TanStack's persisted query cache (vault lists, not credentials). */
  includeQueryCache?: boolean;
}

export interface ClearResult {
  deletedCaches: string[];
  keptCaches: string[];
  queryCacheCleared: boolean;
}

export async function clearAppCache(options: ClearOptions = {}): Promise<ClearResult> {
  const deletedCaches: string[] = [];
  const keptCaches: string[] = [];

  if (typeof caches !== "undefined") {
    try {
      for (const name of await caches.keys()) {
        const isAppShell = name.startsWith(PRECACHE_PREFIX);
        if (isAppShell && !options.includeAppShell) {
          keptCaches.push(name);
          continue;
        }
        if (await caches.delete(name)) deletedCaches.push(name);
      }
    } catch {
      // Cleanup is best-effort; never block the UI.
    }
  }

  let queryCacheCleared = false;
  if (options.includeQueryCache !== false) {
    try {
      const { queryClient } = await import("./queryClient");
      queryClient.clear();
      const { db } = await import("./db");
      await db.setSetting("query-cache-v1", []);
      // Let the next visit refresh vault snapshots instead of trusting the
      // previous sync timestamps.
      await db.setSetting("vault-sync-v1", null);
      queryCacheCleared = true;
    } catch {
      // IndexedDB may be unavailable; memory cache is still cleared above.
    }
  }

  // localStorage is preserved except for derived caches. Sessions, the vault
  // store and the chosen theme intentionally survive a cache clean.
  try {
    const removable: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i) || "";
      if (key.startsWith(SESSION_PREFIX) || key === STORE_KEY) continue;
      if (/thumb|image-cache|media-cache|cloudinary|preview/i.test(key)) removable.push(key);
    }
    removable.forEach((key) => window.localStorage.removeItem(key));
  } catch {
    // Ignore.
  }

  return { deletedCaches, keptCaches, queryCacheCleared };
}

/**
 * Drop the admin console's in-memory response cache without touching the
 * session, so the next panel visit refetches but the user stays signed in.
 */
export async function clearAdminConsoleCache(): Promise<void> {
  const { clearAdminCache } = await import("@/admin/adminCache");
  clearAdminCache();
}

/** Ask for a new build and drop the registration so the old worker cannot serve it. */
async function resetServiceWorker(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    await registration?.update();
    await registration?.unregister();
  } catch {
    // Offline or unsupported; the reload still happens.
  }
}

export async function hardReload(options: ClearOptions & { clear?: boolean } = {}): Promise<void> {
  if (options.clear !== false) {
    // This is the recovery path for a stale bundle, so the precached app shell
    // goes too; the fresh page registers the worker and precaches again.
    await clearAppCache({ ...options, includeAppShell: true });
  }
  await resetServiceWorker();
  window.location.reload();
}

export function formatCacheSize(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return "unknown";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

export const CACHE_ADMIN_PREFIX = ADMIN_PREFIX;
