import { Backup } from "../models/Backup.js";
import { Vault } from "../models/Vault.js";
import { ArchivedMedia } from "../models/ArchivedMedia.js";
import { StorageAccount } from "../models/StorageAccount.js";
import { getStorageSettings } from "../models/StorageSettings.js";
import { nanoid } from "../utils/id.js";
import { serializeAccount } from "./storageAccountService.js";

export function serializeBackup(backup, { includePayload = false } = {}) {
  if (!backup) return null;
  const source = typeof backup.toObject === "function" ? backup.toObject() : backup;
  return {
    backupId: source.backupId,
    type: source.type,
    status: source.status,
    note: source.note || "",
    createdBy: source.createdBy || null,
    scope: source.scope || "all-vaults",
    vaultCount: source.vaultCount || 0,
    mediaCount: source.mediaCount || 0,
    sizeBytes: source.sizeBytes || 0,
    error: source.error || null,
    completedAt: source.completedAt || null,
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
    ...(includePayload ? { payload: source.payload || null } : {}),
  };
}

function sanitizeMedia(media) {
  return {
    id: media._id ? String(media._id) : null,
    type: media.type,
    name: media.name,
    size: media.size,
    sizeBytes: media.sizeBytes ?? null,
    date: media.date,
    starred: Boolean(media.starred),
    url: media.url || null,
    duration: media.duration || null,
    cloudinaryPublicId: media.cloudinaryPublicId || null,
    storageAccountKey: media.storageAccountKey || "default",
    resourceType: media.resourceType || media.type,
    format: media.format || null,
    width: media.width ?? null,
    height: media.height ?? null,
    uploadJobId: media.uploadJobId || null,
    folderId: media.folderId || null,
    replicas: (media.replicas || []).map((replica) => ({
      provider: replica.provider,
      storageAccountKey: replica.storageAccountKey,
      publicId: replica.publicId,
      url: replica.url || null,
      resourceType: replica.resourceType || null,
      format: replica.format || null,
      sizeBytes: replica.sizeBytes || 0,
      createdAt: replica.createdAt || null,
    })),
    trashedAt: media.trashedAt || null,
    trashExpiresAt: media.trashExpiresAt || null,
    trashPreviousFolderId: media.trashPreviousFolderId || null,
  };
}

export async function createBackup({ note = "", createdBy = null } = {}) {
  const backupId = `bkp_${nanoid(12)}`;
  const startedAt = new Date();
  try {
    const [vaults, deletedRecords, accounts, settings] = await Promise.all([
      Vault.find().lean(),
      ArchivedMedia.find().sort({ deletedAt: -1 }).lean(),
      StorageAccount.find().sort({ priority: 1 }).lean(),
      getStorageSettings(),
    ]);

    const vaultSnapshots = vaults.map((vault) => {
      const media = (vault.media || []).map(sanitizeMedia);
      return {
        vaultId: vault.vaultId,
        name: vault.name,
        description: vault.description || "",
        themeColor: vault.themeColor || "#ffffff",
        status: vault.status || "active",
        isAdmin: Boolean(vault.isAdmin),
        createdAt: vault.createdAt || null,
        updatedAt: vault.updatedAt || null,
        folders: (vault.folders || []).map((folder) => ({
          folderId: folder.folderId,
          name: folder.name,
          parentFolderId: folder.parentFolderId || null,
          createdAt: folder.createdAt || null,
          updatedAt: folder.updatedAt || null,
        })),
        media,
        mediaCount: media.length,
        activeMediaCount: media.filter((item) => !item.trashedAt).length,
        trashCount: media.filter((item) => item.trashedAt).length,
        shareEnabled: Boolean(vault.shareEnabled),
        shareCode: vault.shareCode || null,
        shareConfig: vault.shareConfig || { type: "full", sharedIds: [] },
        storageAccountKey: vault.storageAccountKey || null,
        storagePin: vault.storagePin || null,
        recoveryEmail: vault.recoveryEmail || null,
        scheduledDestroyAt: vault.scheduledDestroyAt || null,
        destroyedAt: vault.destroyedAt || null,
        destroyedReason: vault.destroyedReason || null,
      };
    });

    const payload = {
      version: 1,
      generatedAt: startedAt.toISOString(),
      vaults: vaultSnapshots,
      deletedMedia: deletedRecords.map((doc) => ({
        id: String(doc._id),
        vaultId: doc.vaultId,
        vaultName: doc.vaultName || null,
        originalMediaId: doc.originalMediaId,
        type: doc.type,
        name: doc.name,
        size: doc.size || null,
        sizeBytes: doc.sizeBytes || 0,
        date: doc.date || null,
        duration: doc.duration || null,
        format: doc.format || null,
        originalUrl: doc.originalUrl || null,
        originalPublicId: doc.originalPublicId || null,
        archivedPublicId: doc.archivedPublicId,
        storageAccountKey: doc.storageAccountKey || "default",
        replicas: doc.replicas || [],
        resourceType: doc.resourceType || doc.type,
        moveState: doc.moveState || "moved",
        deletedAt: doc.deletedAt || null,
        deletedVia: doc.deletedVia || null,
        status: doc.status || "archived",
        restoredAt: doc.restoredAt || null,
      })),
      storageAccounts: accounts.map((account) => serializeAccount(account, { includeUsage: false })),
      storageSettings: {
        strategy: settings.strategy,
        fillThresholdPct: settings.fillThresholdPct,
        defaultAcceptingUploads: settings.defaultAcceptingUploads,
        primaryStorageAccountKey: settings.primaryStorageAccountKey || null,
        primaryServerUrl: settings.primaryServerUrl || null,
        secondaryServerUrl: settings.secondaryServerUrl || null,
        rateLimits: settings.rateLimits,
        rateLimitExemptVaultIds: settings.rateLimitExemptVaultIds || [],
        uploadMaxFileBytesOverride: settings.uploadMaxFileBytesOverride ?? null,
        replicationEnabled: Boolean(settings.replicationEnabled),
        replicationCopies: settings.replicationCopies || 2,
        replicationTargetKeys: settings.replicationTargetKeys || [],
      },
      summary: {
        vaultCount: vaultSnapshots.length,
        activeVaultCount: vaultSnapshots.filter((vault) => !vault.destroyedAt).length,
        mediaCount: vaultSnapshots.reduce((sum, vault) => sum + vault.mediaCount, 0),
        deletedMediaCount: deletedRecords.length,
        storageAccountCount: accounts.length,
      },
    };

    const serialized = JSON.stringify(payload);
    const sizeBytes = Buffer.byteLength(serialized, "utf8");
    const backup = await Backup.create({
      backupId,
      type: "manual",
      status: "completed",
      note: String(note || "").slice(0, 300),
      createdBy,
      scope: "all-vaults",
      vaultCount: payload.summary.vaultCount,
      mediaCount: payload.summary.mediaCount,
      sizeBytes,
      payload,
      completedAt: new Date(),
    });
    return serializeBackup(backup);
  } catch (error) {
    await Backup.create({
      backupId,
      type: "manual",
      status: "failed",
      note: String(note || "").slice(0, 300),
      createdBy,
      scope: "all-vaults",
      error: String(error?.message || "Backup failed").slice(0, 500),
    }).catch(() => {});
    throw error;
  }
}

export async function listBackups({ page = 1, limit = 25 } = {}) {
  const safePage = Math.max(Number(page) || 1, 1);
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const filter = {};
  const [backups, total] = await Promise.all([
    Backup.find(filter)
      .select("-payload")
      .sort({ createdAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit),
    Backup.countDocuments(filter),
  ]);
  return {
    backups: backups.map((backup) => serializeBackup(backup)),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      hasMore: safePage * safeLimit < total,
    },
  };
}

export async function getBackup(backupId, { includePayload = false } = {}) {
  const backup = await Backup.findOne({ backupId });
  if (!backup) return null;
  return serializeBackup(backup, { includePayload });
}

export async function deleteBackup(backupId) {
  const backup = await Backup.findOneAndDelete({ backupId });
  return Boolean(backup);
}
