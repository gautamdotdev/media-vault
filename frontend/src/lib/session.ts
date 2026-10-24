const KEY_PREFIX = "media-vault-session:";

export interface StoredSession {
  vaultId: string;
  token: string;
  expiresAt: string;
}

const memory = new Map<string, StoredSession>();

function storage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function setSession(vaultId: string, token: string, expiresAt: string): void {
  const session: StoredSession = { vaultId, token, expiresAt };
  memory.set(vaultId, session);
  try {
    storage()?.setItem(KEY_PREFIX + vaultId, JSON.stringify(session));
  } catch {
    /* storage may be unavailable in private mode */
  }
}

export function getSession(vaultId: string): StoredSession | null {
  const cached = memory.get(vaultId);
  if (cached) {
    if (new Date(cached.expiresAt).getTime() > Date.now()) return cached;
    clearSession(vaultId);
    return null;
  }

  const raw = storage()?.getItem(KEY_PREFIX + vaultId);
  if (!raw) return null;

  try {
    const session = JSON.parse(raw) as StoredSession;
    if (!session.token || new Date(session.expiresAt).getTime() <= Date.now()) {
      clearSession(vaultId);
      return null;
    }
    memory.set(vaultId, session);
    return session;
  } catch {
    clearSession(vaultId);
    return null;
  }
}

export function getToken(vaultId: string): string | null {
  return getSession(vaultId)?.token ?? null;
}

export function clearSession(vaultId: string): void {
  memory.delete(vaultId);
  try {
    storage()?.removeItem(KEY_PREFIX + vaultId);
  } catch {
    /* ignore */
  }
}

export function clearAllSessions(): void {
  memory.clear();
  const store = storage();
  if (!store) return;
  const keys: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (key?.startsWith(KEY_PREFIX)) keys.push(key);
  }
  keys.forEach((key) => store.removeItem(key));
}

export function authHeaders(vaultId?: string | null): Record<string, string> {
  if (!vaultId) return {};
  const token = getToken(vaultId);
  return token ? { Authorization: `Bearer ${token}` } : {};
}
