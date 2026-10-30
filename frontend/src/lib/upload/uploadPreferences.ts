import { useCallback, useSyncExternalStore } from "react";

/**
 * Persistent upload quality preference.
 *
 * The default is optimized (compressed to WebP) because it keeps uploads fast.
 * Users who need the exact original bytes can enable "Original quality" in the
 * upload view; the choice is remembered per browser so a retry or an upload
 * resumed after a reload keeps the same policy.
 */

const STORAGE_KEY = "media-vault-upload-original-quality";

type Listener = (value: boolean) => void;
const listeners = new Set<Listener>();

export function getOriginalQualityPreference(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function setOriginalQualityPreference(value: boolean): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, value ? "true" : "false");
    } catch {
      /* Private mode or a full quota: keep the in-memory listeners working. */
    }
  }
  listeners.forEach((listener) => listener(value));
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);

  // Keep other tabs in sync with the same preference.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return;
    listener(event.newValue === "true");
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }

  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

export function useOriginalQualityPreference(): [boolean, (value: boolean) => void] {
  const enabled = useSyncExternalStore(
    subscribe,
    getOriginalQualityPreference,
    () => false,
  );
  const setEnabled = useCallback((value: boolean) => {
    setOriginalQualityPreference(value);
  }, []);

  return [enabled, setEnabled];
}
