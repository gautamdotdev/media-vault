import type { Vault, VaultMap } from "@/components/vault/types";

const DB_NAME = "media-vault-db";
const DB_VERSION = 1;
const STORE_VAULTS = "vaults";
const STORE_PENDING = "pending-operations";
const STORE_SETTINGS = "settings";

export interface PendingOperation {
  id: string;
  type: "create" | "update" | "delete" | "upload" | "toggle-star" | "share" | "delete-media" | "clear-media";
  vaultId: string;
  data: any;
  timestamp: number;
  retryCount: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function getDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;

      if (!db.objectStoreNames.contains(STORE_VAULTS)) {
        const vaultStore = db.createObjectStore(STORE_VAULTS, { keyPath: "id" });
        vaultStore.createIndex("by-name", "name", { unique: false });
        vaultStore.createIndex("by-updated", "updatedAt", { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_PENDING)) {
        const pendingStore = db.createObjectStore(STORE_PENDING, { keyPath: "id" });
        pendingStore.createIndex("by-timestamp", "timestamp", { unique: false });
        pendingStore.createIndex("by-vault", "vaultId", { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, { keyPath: "key" });
      }
    };
  });

  return dbPromise;
}

export const db = {
  async getVaults(): Promise<VaultMap> {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_VAULTS, "readonly");
      const store = tx.objectStore(STORE_VAULTS);
      const request = store.getAll();

      request.onsuccess = () => {
        const vaults: VaultMap = {};
        request.result.forEach((vault: Vault) => {
          vaults[vault.id] = vault;
        });
        resolve(vaults);
      };
      request.onerror = () => reject(request.error);
    });
  },

  async getVault(id: string): Promise<Vault | undefined> {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_VAULTS, "readonly");
      const store = tx.objectStore(STORE_VAULTS);
      const request = store.get(id);

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  },

  async saveVault(vault: Vault): Promise<void> {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_VAULTS, "readwrite");
      const store = tx.objectStore(STORE_VAULTS);
      const vaultWithTimestamp = { ...vault, updatedAt: Date.now() };
      const request = store.put(vaultWithTimestamp);

      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  },

  async saveVaults(vaults: VaultMap): Promise<void> {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_VAULTS, "readwrite");
      const store = tx.objectStore(STORE_VAULTS);

      let completed = 0;
      const total = Object.values(vaults).length;

      if (total === 0) {
        resolve();
        return;
      }

      Object.values(vaults).forEach((vault) => {
        const request = store.put({ ...vault, updatedAt: Date.now() });
        request.onsuccess = () => {
          completed++;
          if (completed === total) resolve();
        };
        request.onerror = () => reject(request.error);
      });
    });
  },

  async deleteVault(id: string): Promise<void> {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_VAULTS, "readwrite");
      const store = tx.objectStore(STORE_VAULTS);
      const request = store.delete(id);

      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  },

  async clearVaults(): Promise<void> {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_VAULTS, "readwrite");
      const store = tx.objectStore(STORE_VAULTS);
      const request = store.clear();

      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  },

  async addPendingOperation(op: Omit<PendingOperation, "id" | "timestamp" | "retryCount">): Promise<string> {
    const db = await getDB();
    const id = `${op.type}-${op.vaultId}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const operation: PendingOperation = {
      ...op,
      id,
      timestamp: Date.now(),
      retryCount: 0,
    };

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PENDING, "readwrite");
      const store = tx.objectStore(STORE_PENDING);
      const request = store.add(operation);

      request.onsuccess = () => resolve(id);
      request.onerror = () => reject(request.error);
    });
  },

  async getPendingOperations(): Promise<PendingOperation[]> {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PENDING, "readonly");
      const store = tx.objectStore(STORE_PENDING);
      const request = store.getAll();

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  },

  async getPendingOperationsByVault(vaultId: string): Promise<PendingOperation[]> {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PENDING, "readonly");
      const store = tx.objectStore(STORE_PENDING);
      const index = store.index("by-vault");
      const request = index.getAll(vaultId);

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  },

  async updatePendingOperation(op: PendingOperation): Promise<void> {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PENDING, "readwrite");
      const store = tx.objectStore(STORE_PENDING);
      const request = store.put(op);

      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  },

  async deletePendingOperation(id: string): Promise<void> {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PENDING, "readwrite");
      const store = tx.objectStore(STORE_PENDING);
      const request = store.delete(id);

      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  },

  async clearPendingOperations(): Promise<void> {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PENDING, "readwrite");
      const store = tx.objectStore(STORE_PENDING);
      const request = store.clear();

      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  },

  async getSetting(key: string): Promise<any> {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SETTINGS, "readonly");
      const store = tx.objectStore(STORE_SETTINGS);
      const request = store.get(key);

      request.onsuccess = () => resolve(request.result?.value);
      request.onerror = () => reject(request.error);
    });
  },

  async setSetting(key: string, value: any): Promise<void> {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SETTINGS, "readwrite");
      const store = tx.objectStore(STORE_SETTINGS);
      const request = store.put({ key, value });

      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  },
};

export async function initDB(): Promise<void> {
  await getDB();
}