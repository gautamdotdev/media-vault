import { useCallback, useEffect, useMemo, useRef, useState, type DependencyList } from "react";
import { AdminApiError } from "./adminApi";
import {
  ADMIN_CACHE_DEFAULT_TTL,
  adminCacheKey,
  isAdminCacheStale,
  loadAdminData,
  readAdminCache,
  writeAdminCache,
} from "./adminCache";

export function adminErrorMessage(error: unknown): string {
  if (error instanceof AdminApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong";
}

interface CachedState<T> {
  key: string;
  data: T | null;
  error: string | null;
  loading: boolean;
  updatedAt: number | null;
}

/**
 * Stale-while-revalidate data hook for the admin panels.
 *
 * `key` names the dataset and `deps` are appended to it (page, filters, id).
 * Switching back to a panel therefore renders the previous response instantly
 * and only hits the network when the cached copy is older than `ttl`.
 */
export function useAdminData<T>(
  key: string,
  loader: () => Promise<T>,
  deps: DependencyList = [],
  options: { ttl?: number } = {},
) {
  const ttl = options.ttl ?? ADMIN_CACHE_DEFAULT_TTL;
  const cacheKey = useMemo(() => adminCacheKey(key, deps), [key, ...deps]);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  const cached = useMemo(() => readAdminCache<T>(cacheKey), [cacheKey]);

  const [state, setState] = useState<CachedState<T>>(() => {
    const initial = readAdminCache<T>(cacheKey);
    return {
      key: cacheKey,
      data: initial?.data ?? null,
      error: null,
      loading: !initial,
      updatedAt: initial?.updatedAt ?? null,
    };
  });

  // Derived view: when deps change, the cache lookup is authoritative until the
  // effect below installs a new state for this key.
  const current = state.key === cacheKey ? state : null;
  const data = current ? current.data : (cached?.data ?? null);
  const loading = current ? current.loading : !cached;
  const error = current?.error ?? null;
  const updatedAt = current?.updatedAt ?? cached?.updatedAt ?? null;

  const fetchData = useCallback(
    async (background: boolean, force = false): Promise<T | null> => {
      if (!force && !isAdminCacheStale(cacheKey, ttl)) {
        const hit = readAdminCache<T>(cacheKey);
        if (hit) {
          setState({
            key: cacheKey,
            data: hit.data,
            error: null,
            loading: false,
            updatedAt: hit.updatedAt,
          });
          return hit.data;
        }
      }

      setState((prev) => ({
        key: cacheKey,
        data: prev.key === cacheKey ? prev.data : (readAdminCache<T>(cacheKey)?.data ?? null),
        error: null,
        loading: background ? prev.loading : true,
        updatedAt: prev.key === cacheKey ? prev.updatedAt : null,
      }));

      try {
        const result = await loadAdminData(cacheKey, () => loaderRef.current());
        setState({
          key: cacheKey,
          data: result,
          error: null,
          loading: false,
          updatedAt: Date.now(),
        });
        return result;
      } catch (loadError) {
        // Keep showing stale data when a background refresh fails; only a cold
        // load turns into a blocking error state.
        setState((prev) => {
          const previous = prev.key === cacheKey ? prev.data : (readAdminCache<T>(cacheKey)?.data ?? null);
          return {
            key: cacheKey,
            data: previous,
            error: adminErrorMessage(loadError),
            loading: false,
            updatedAt: prev.key === cacheKey ? prev.updatedAt : null,
          };
        });
        return null;
      }
    },
    [cacheKey, ttl],
  );

  useEffect(() => {
    const hit = readAdminCache<T>(cacheKey);
    const fresh = hit !== null && !isAdminCacheStale(cacheKey, ttl);
    if (fresh) {
      setState({
        key: cacheKey,
        data: hit.data,
        error: null,
        loading: false,
        updatedAt: hit.updatedAt,
      });
      return;
    }
    void fetchData(true);
    // fetchData already depends on cacheKey/ttl.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey, ttl]);

  const reload = useCallback(async (): Promise<void> => {
    await fetchData(false, true);
  }, [fetchData]);

  const setData = useCallback(
    (updater: T | ((previous: T | null) => T)) => {
      setState((prev) => {
        const previous = prev.key === cacheKey ? prev.data : (readAdminCache<T>(cacheKey)?.data ?? null);
        const next =
          typeof updater === "function"
            ? (updater as (value: T | null) => T)(previous)
            : updater;
        writeAdminCache(cacheKey, next);
        return {
          key: cacheKey,
          data: next,
          error: null,
          loading: false,
          updatedAt: Date.now(),
        };
      });
    },
    [cacheKey],
  );

  const setError = useCallback(
    (message: string | null) => {
      setState((prev) => ({
        key: cacheKey,
        data: prev.key === cacheKey ? prev.data : null,
        error: message,
        loading: false,
        updatedAt: prev.key === cacheKey ? prev.updatedAt : null,
      }));
    },
    [cacheKey],
  );

  return {
    data,
    loading,
    /** True while a manual refresh runs with data already on screen. */
    refreshing: loading && Boolean(data),
    error,
    updatedAt,
    reload,
    setData,
    setError,
  };
}
