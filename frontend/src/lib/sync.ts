import { api } from "@/lib/api";
import { db } from "@/lib/db";
import type { PendingOperation } from "@/lib/db";
import type { Vault } from "@/components/vault/types";

let syncInProgress = false;
let syncInterval: number | null = null;

export function startSyncInterval(intervalMs = 30000): void {
  if (syncInterval) return;
  syncInterval = window.setInterval(() => {
    if (navigator.onLine) {
      syncPendingOperations();
    }
  }, intervalMs);
}

export function stopSyncInterval(): void {
  if (syncInterval) {
    clearInterval(syncInterval);
    syncInterval = null;
  }
}

export async function syncPendingOperations(): Promise<void> {
  if (syncInProgress || !navigator.onLine) return;

  syncInProgress = true;

  try {
    const operations = await db.getPendingOperations();
    const operationsByVault = new Map<string, PendingOperation[]>();

    for (const op of operations) {
      if (!operationsByVault.has(op.vaultId)) {
        operationsByVault.set(op.vaultId, []);
      }
      operationsByVault.get(op.vaultId)!.push(op);
    }

    for (const [vaultId, ops] of operationsByVault) {
      await syncVaultOperations(vaultId, ops);
    }
  } catch (error) {
    console.error("Sync failed:", error);
  } finally {
    syncInProgress = false;
  }
}

async function syncVaultOperations(_vaultId: string, operations: PendingOperation[]): Promise<void> {
  const sortedOps = operations.sort((a, b) => a.timestamp - b.timestamp);

  for (const op of sortedOps) {
    if (op.retryCount >= 5) {
      console.error(`Operation ${op.id} exceeded max retries, removing`);
      await db.deletePendingOperation(op.id);
      continue;
    }

    try {
      await executeOperation(op);
      await db.deletePendingOperation(op.id);
    } catch (error) {
      console.error(`Failed to sync operation ${op.id}:`, error);
      op.retryCount++;
      await db.updatePendingOperation(op);
    }
  }
}

async function executeOperation(op: PendingOperation): Promise<void> {
  switch (op.type) {
    case "create":
      await api.createVault(op.data);
      break;

    case "update":
      await api.saveVault(op.vaultId, op.data);
      break;

    case "delete":
      await api.deleteVault(op.vaultId);
      break;

    case "upload":
      await api.uploadMedia(op.vaultId, op.data.files);
      break;

    case "toggle-star":
      await api.toggleStar(op.vaultId, op.data.mediaId);
      break;

    case "delete-media":
      await api.removeMedia(op.vaultId, op.data.ids);
      break;

    case "clear-media":
      await api.clearAllMedia(op.vaultId);
      break;

    case "share":
      await api.updateShareSettings(op.vaultId, op.data);
      break;

    default:
      console.warn(`Unknown operation type: ${(op as any).type}`);
  }
}

export async function queueOperation(
  type: PendingOperation["type"],
  vaultId: string,
  data: any
): Promise<string> {
  return db.addPendingOperation({ type, vaultId, data });
}

export async function syncVaultFromServer(vaultId: string, password: string): Promise<Vault | null> {
  try {
    const vault = await api.accessVault(vaultId, password);
    await db.saveVault(vault);
    return vault;
  } catch (error) {
    console.error(`Failed to sync vault ${vaultId}:`, error);
    return null;
  }
}

export async function syncAllVaultsFromServer(vaultIds: string[], passwords: Record<string, string>): Promise<Vault[]> {
  const results: Vault[] = [];

  for (const id of vaultIds) {
    const password = passwords[id];
    if (!password) continue;

    const vault = await syncVaultFromServer(id, password);
    if (vault) results.push(vault);
  }

  return results;
}

export function isSyncing(): boolean {
  return syncInProgress;
}

export function registerSyncListeners(): void {
  window.addEventListener("online", () => {
    console.log("Back online, syncing...");
    syncPendingOperations();
  });

  window.addEventListener("offline", () => {
    console.log("Gone offline");
  });
}