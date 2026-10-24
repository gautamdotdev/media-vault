import { api } from "@/lib/api";
import { db } from "@/lib/db";
import type { PendingOperation } from "@/lib/db";
import type { Vault } from "@/components/vault/types";
import { getSession } from "@/lib/session";
import { resumePendingUploads } from "@/lib/cloudinaryUpload";

let syncInProgress = false;
let syncInterval: number | null = null;

export function startSyncInterval(intervalMs = 30000): void {
  if (syncInterval) return;
  syncInterval = window.setInterval(() => {
    if (navigator.onLine) {
      void syncPendingOperations();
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

    // Blobs queued while offline live in Dexie rather than the operation log.
    await resumePendingUploads(async (vaultId, media) => {
      await api.addMediaToVault(vaultId, [media]);
    });
  } catch (error) {
    console.error("Sync failed:", error);
  } finally {
    syncInProgress = false;
  }
}

async function syncVaultOperations(_vaultId: string, operations: PendingOperation[]): Promise<void> {
  const sortedOps = [...operations].sort((a, b) => a.timestamp - b.timestamp);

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
      if (Array.isArray(op.data?.media)) {
        await api.addMediaToVault(op.vaultId, op.data.media);
      }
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

export async function retryOperation(id: string): Promise<void> {
  const operations = await db.getPendingOperations();
  const operation = operations.find((op) => op.id === id);
  if (!operation) return;

  operation.retryCount = 0;
  await db.updatePendingOperation(operation);
  await syncPendingOperations();
}

export async function discardOperation(id: string): Promise<void> {
  await db.deletePendingOperation(id);
}

export async function queueOperation(
  type: PendingOperation["type"],
  vaultId: string,
  data: any,
): Promise<string> {
  return db.addPendingOperation({ type, vaultId, data });
}

export async function syncVaultFromServer(vaultId: string): Promise<Vault | null> {
  if (!getSession(vaultId)) return null;

  try {
    const vault = await api.getVaultBySession(vaultId);
    await db.saveVault(vault);
    return vault;
  } catch (error) {
    console.error(`Failed to sync vault ${vaultId}:`, error);
    return null;
  }
}

export async function syncAllVaultsFromServer(vaultIds: string[]): Promise<Vault[]> {
  const results: Vault[] = [];

  for (const id of vaultIds) {
    const vault = await syncVaultFromServer(id);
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
    void syncPendingOperations();
  });
}
