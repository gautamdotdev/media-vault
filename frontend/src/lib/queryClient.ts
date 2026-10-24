import { QueryClient } from "@tanstack/react-query";
import { db } from "./db";

const CACHE_SETTING = "query-cache-v1";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      networkMode: "offlineFirst",
      staleTime: 30_000,
      gcTime: 24 * 60 * 60 * 1000,
      retry: (failureCount, error) => {
        const status = (error as { status?: number }).status;
        if (status && status >= 400 && status < 500) return false;
        return failureCount < 2;
      },
      refetchOnWindowFocus: false,
    },
    mutations: {
      networkMode: "offlineFirst",
      retry: 0,
    },
  },
});

interface SerializedQuery {
  key: readonly unknown[];
  data: unknown;
  updatedAt: number;
}

export async function hydrateQueryCache(): Promise<void> {
  const cached = (await db.getSetting(CACHE_SETTING)) as SerializedQuery[] | undefined;
  if (!Array.isArray(cached)) return;

  for (const item of cached) {
    if (!Array.isArray(item.key) || item.data === undefined) continue;
    queryClient.setQueryData(item.key, item.data, {
      updatedAt: item.updatedAt || Date.now(),
    });
  }
}

let saveTimer: number | null = null;
let unsubscribe: (() => void) | null = null;

async function persistQueryCache(): Promise<void> {
  const entries: SerializedQuery[] = queryClient
    .getQueryCache()
    .getAll()
    .filter((query) => query.state.data !== undefined && query.state.status === "success")
    .map((query) => ({
      key: query.queryKey,
      data: query.state.data,
      updatedAt: query.state.dataUpdatedAt,
    }));

  try {
    await db.setSetting(CACHE_SETTING, entries);
  } catch (error) {
    console.warn("Failed to persist query cache", error);
  }
}

export function startQueryCachePersistence(): () => void {
  if (unsubscribe) return unsubscribe;

  unsubscribe = queryClient.getQueryCache().subscribe(() => {
    if (saveTimer) window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      void persistQueryCache();
    }, 750);
  });

  return unsubscribe;
}
