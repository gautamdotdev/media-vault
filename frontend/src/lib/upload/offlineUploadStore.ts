import Dexie, { type Table } from "dexie";

export interface QueuedUpload {
  id: string;
  vaultId: string;
  name: string;
  type: string;
  lastModified: number;
  size: number;
  blob: Blob;
  createdAt: number;
  attempts: number;
  folderId?: string | null;
}

class UploadDatabase extends Dexie {
  uploads!: Table<QueuedUpload, string>;

  constructor() {
    super("media-vault-uploads");
    this.version(1).stores({
      uploads: "id, vaultId, createdAt",
    });
  }
}

const uploadDb = new UploadDatabase();

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function persistQueuedUpload(
  file: File,
  vaultId: string,
  id: string,
  folderId: string | null = null,
): Promise<void> {
  await requestPersistentStorage();
  await uploadDb.uploads.put({
    id,
    vaultId,
    name: file.name,
    type: file.type,
    lastModified: file.lastModified,
    size: file.size,
    blob: file,
    createdAt: Date.now(),
    attempts: 0,
    folderId,
  });
}

export async function removeQueuedUpload(id: string): Promise<void> {
  await uploadDb.uploads.delete(id);
}

export async function incrementQueuedUploadAttempts(id: string): Promise<void> {
  const item = await uploadDb.uploads.get(id);
  if (item) {
    await uploadDb.uploads.update(id, { attempts: item.attempts + 1 });
  }
}

export async function getQueuedUploads(vaultId?: string): Promise<QueuedUpload[]> {
  if (vaultId) {
    return uploadDb.uploads.where("vaultId").equals(vaultId).sortBy("createdAt");
  }
  return uploadDb.uploads.orderBy("createdAt").toArray();
}

export function queuedUploadToFile(item: QueuedUpload): File {
  return new File([item.blob], item.name, {
    type: item.type,
    lastModified: item.lastModified,
  });
}

export async function clearQueuedUploads(vaultId?: string): Promise<void> {
  if (vaultId) {
    const ids = await uploadDb.uploads.where("vaultId").equals(vaultId).primaryKeys();
    await uploadDb.uploads.bulkDelete(ids);
    return;
  }
  await uploadDb.uploads.clear();
}
