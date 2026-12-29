import { env } from "../config/config.js";
import { ArchivedMedia } from "../models/ArchivedMedia.js";
import { ArchiveGrant } from "../models/ArchiveGrant.js";
import { ArchiveRequest } from "../models/ArchiveRequest.js";
import { BiometricCredential } from "../models/BiometricCredential.js";
import { StorageAccount } from "../models/StorageAccount.js";
import { StorageMigration } from "../models/StorageMigration.js";
import { UploadJob } from "../models/UploadJob.js";
import { Vault } from "../models/Vault.js";
import { Backup } from "../models/Backup.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { AppError } from "../utils/errors.js";
import { escapeRegex } from "../utils/activityLog.js";
import { formatBytes } from "../utils/id.js";
import {
  archiveMedia,
  findActiveGrant,
  restoreArchivedMedia,
  resolveArchiveAccess,
  serializeArchivedMedia,
  serializeGrant,
  serializeRequest,
} from "../services/archiveService.js";
import {
  createAccount,
  listAccounts,
  refreshUsage,
  retireAccount,
  rotateCredentials,
  serializeAccount,
  testAccount,
  updateAccount,
} from "../services/storageAccountService.js";
import {
  getStorageSettingsDoc,
  invalidateReservedCache,
} from "../services/storageRouter.js";
import { invalidateRateLimitSettingsCache } from "../middleware/rateLimiters.js";
import {
  runNextMigrationBatch,
  startMigration,
} from "../services/storageMigrationService.js";
import { cancelJob, serializeJob } from "../services/uploadJobService.js";
import { sweep } from "../services/sweeper.js";
import { getDatabaseStats, cleanupEphemeralData } from "../services/dbStatsService.js";
import { listAdminAudit, recordAdminAudit } from "../services/adminAuditService.js";
import { destroyVaultInternal } from "../services/vaultDestructionService.js";
import {
  createBackup,
  deleteBackup,
  getBackup,
  listBackups,
} from "../services/backupService.js";
import { createVaultToken } from "../utils/session.js";
import { normalizeVault } from "../utils/vault.js";

function pagination(query) {
  const page = Math.max(Number(query.page) || 1, 1);
  const limit = Math.min(Math.max(Number(query.limit) || 25, 1), 100);
  return { page, limit, skip: (page - 1) * limit };
}

function pageResult(items, total, page, limit) {
  return {
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      hasMore: page * limit < total,
    },
  };
}

function serializeAdminVault(vault, archived = null) {
  const mediaBytes = (vault.media || []).reduce(
    (sum, item) => sum + (Number(item.sizeBytes) || 0),
    0,
  );
  return {
    vaultId: vault.vaultId,
    name: vault.name,
    description: vault.description || "",
    createdAt: vault.createdAt,
    updatedAt: vault.updatedAt,
    status: vault.status || "active",
    isAdmin: Boolean(vault.isAdmin),
    destroyedAt: vault.destroyedAt || null,
    destroyedReason: vault.destroyedReason || null,
    shareEnabled: Boolean(vault.shareEnabled),
    shareCode: vault.shareCode || null,
    storageAccountKey: vault.storageAccountKey || null,
    storagePin: vault.storagePin || null,
    mediaCount: (vault.media || []).length,
    activeMediaCount: (vault.media || []).filter((item) => !item.trashedAt).length,
    trashCount: (vault.media || []).filter((item) => item.trashedAt).length,
    mediaBytes,
    mediaSize: formatBytes(mediaBytes),
    archivedCount: archived?.count || 0,
    archivedBytes: archived?.bytes || 0,
    deletedCount: archived?.count || 0,
    deletedBytes: archived?.bytes || 0,
    recoveryEmail: vault.recoveryEmail || null,
    scheduledDestroyAt: vault.scheduledDestroyAt || null,
    biometricRequired: Boolean(vault.security?.biometricRequired),
  };
}

async function archivedTotalsByVault(vaultIds) {
  if (!vaultIds.length) return new Map();
  const rows = await ArchivedMedia.aggregate([
    { $match: { vaultId: { $in: vaultIds }, status: { $in: ["archived", "deleted"] } } },
    {
      $group: {
        _id: "$vaultId",
        count: { $sum: 1 },
        bytes: { $sum: "$sizeBytes" },
      },
    },
  ]);
  return new Map(rows.map((row) => [row._id, { count: row.count, bytes: row.bytes }]));
}

// ---------------------------------------------------------------- overview

export const getOverview = asyncHandler(async (_req, res) => {
  const [
    accounts,
    stats,
    archiveTotals,
    deletedTotals,
    recentAudit,
    jobCounts,
    pendingRequests,
    vaultCounts,
    backupCount,
    latestBackup,
  ] = await Promise.all([
    listAccounts(),
    getDatabaseStats(),
    ArchivedMedia.aggregate([
      { $match: { status: "archived" } },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          bytes: { $sum: "$sizeBytes" },
          pendingMoves: {
            $sum: { $cond: [{ $in: ["$moveState", ["pending", "failed"]] }, 1, 0] },
          },
        },
      },
    ]),
    ArchivedMedia.aggregate([
      { $match: { status: { $in: ["archived", "deleted"] } } },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          bytes: { $sum: "$sizeBytes" },
          kept: { $sum: { $cond: [{ $eq: ["$moveState", "kept"] }, 1, 0] } },
        },
      },
    ]),
    listAdminAudit({ page: 1, limit: 8 }),
    UploadJob.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
    ArchiveRequest.countDocuments({ status: "pending" }),
    Vault.aggregate([
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          active: { $sum: { $cond: [{ $eq: ["$destroyedAt", null] }, 1, 0] } },
          destroyed: { $sum: { $cond: [{ $ne: ["$destroyedAt", null] }, 1, 0] } },
          scheduledDestruction: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$destroyedAt", null] },
                    { $ne: ["$scheduledDestroyAt", null] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          trashItems: {
            $sum: {
              $size: {
                $filter: {
                  input: { $ifNull: ["$media", []] },
                  as: "item",
                  cond: { $ne: ["$$item.trashedAt", null] },
                },
              },
            },
          },
        },
      },
    ]),
    Backup.countDocuments(),
    Backup.findOne().sort({ createdAt: -1 }).select("backupId status completedAt createdAt").lean(),
  ]);

  const vaultRow = vaultCounts[0] || {};
  res.json({
    success: true,
    overview: {
      stats,
      accounts: accounts.map((account) => serializeAccount(account, { includeUsage: false })),
      archive: {
        count: archiveTotals[0]?.count || 0,
        bytes: archiveTotals[0]?.bytes || 0,
        pendingMoves: archiveTotals[0]?.pendingMoves || 0,
        pendingRequests,
      },
      deletedMedia: {
        count: deletedTotals[0]?.count || 0,
        bytes: deletedTotals[0]?.bytes || 0,
        keptFiles: deletedTotals[0]?.kept || 0,
      },
      vaults: {
        total: vaultRow.total || 0,
        active: vaultRow.active || 0,
        destroyed: vaultRow.destroyed || 0,
        scheduledDestruction: vaultRow.scheduledDestruction || 0,
        trashItems: vaultRow.trashItems || 0,
      },
      backups: {
        count: backupCount || 0,
        latest: latestBackup || null,
      },
      jobs: Object.fromEntries(jobCounts.map((row) => [row._id, row.count])),
      recentAudit: recentAudit.logs,
      limits: {
        mongoStorageLimitBytes: env.mongoStorageLimitBytes || null,
        archiveAccessMaxDays: env.archiveAccessMaxDays,
        uploadJobTtlHours: env.uploadJobTtlHours,
      },
    },
  });
});

// ----------------------------------------------------------------- storage

export const getStorageAccounts = asyncHandler(async (_req, res) => {
  const accounts = await listAccounts();
  const settings = await getStorageSettingsDoc();
  res.json({
    success: true,
    accounts: accounts.map((account) => serializeAccount(account)),
    settings: {
      strategy: settings.strategy,
      fillThresholdPct: settings.fillThresholdPct,
      defaultAcceptingUploads: settings.defaultAcceptingUploads,
      primaryStorageAccountKey: settings.primaryStorageAccountKey || null,
      primaryServerUrl: settings.primaryServerUrl || null,
      secondaryServerUrl: settings.secondaryServerUrl || null,
      rateLimits: settings.rateLimits,
      rateLimitExemptVaultIds: settings.rateLimitExemptVaultIds || [],
      maxUploadFileBytes:
        settings.uploadMaxFileBytesOverride ?? env.maxUploadFileBytes,
      uploadMaxFileBytesOverride: settings.uploadMaxFileBytesOverride ?? null,
      defaultMaxUploadFileBytes: env.maxUploadFileBytes,
      vpsEnabled: env.vpsEnabled,
      replicationEnabled: Boolean(settings.replicationEnabled),
      replicationCopies: settings.replicationCopies || 2,
      replicationTargetKeys: settings.replicationTargetKeys || [],
    },
  });
});

export const createStorageAccount = asyncHandler(async (req, res) => {
  const account = await createAccount(req.body, { createdBy: req.admin.vaultId });
  await recordAdminAudit(req, {
    action: "storage_account_created",
    target: { type: "storage-account", id: account.key },
    details: { label: account.label, provider: account.provider, cloudName: account.cloudName },
  });
  res.status(201).json({ success: true, account });
});

export const updateStorageAccount = asyncHandler(async (req, res) => {
  const account = await updateAccount(req.params.key, req.body);
  invalidateReservedCache();
  await recordAdminAudit(req, {
    action: "storage_account_updated",
    target: { type: "storage-account", id: req.params.key },
    details: { fields: Object.keys(req.body) },
  });
  res.json({ success: true, account });
});

export const retireStorageAccount = asyncHandler(async (req, res) => {
  const account = await retireAccount(req.params.key);
  await recordAdminAudit(req, {
    action: "storage_account_retired",
    target: { type: "storage-account", id: req.params.key },
  });
  res.json({ success: true, account });
});

export const rotateStorageCredentials = asyncHandler(async (req, res) => {
  const account = await rotateCredentials(req.params.key, req.body);
  await recordAdminAudit(req, {
    action: "storage_account_credentials_rotated",
    target: { type: "storage-account", id: req.params.key },
  });
  res.json({ success: true, account });
});

export const testStorageAccount = asyncHandler(async (req, res) => {
  const account = await testAccount(req.params.key);
  res.json({ success: true, account });
});

export const refreshStorageUsage = asyncHandler(async (req, res) => {
  const account = await refreshUsage(req.params.key);
  res.json({ success: true, account });
});

export const getStorageSettings = asyncHandler(async (_req, res) => {
  const settings = await getStorageSettingsDoc();
  res.json({
    success: true,
    settings: {
      strategy: settings.strategy,
      fillThresholdPct: settings.fillThresholdPct,
      defaultAcceptingUploads: settings.defaultAcceptingUploads,
      primaryStorageAccountKey: settings.primaryStorageAccountKey || null,
      primaryServerUrl: settings.primaryServerUrl || null,
      secondaryServerUrl: settings.secondaryServerUrl || null,
      rateLimits: settings.rateLimits,
      rateLimitExemptVaultIds: settings.rateLimitExemptVaultIds || [],
      maxUploadFileBytes:
        settings.uploadMaxFileBytesOverride ?? env.maxUploadFileBytes,
      uploadMaxFileBytesOverride: settings.uploadMaxFileBytesOverride ?? null,
      defaultMaxUploadFileBytes: env.maxUploadFileBytes,
      vpsEnabled: env.vpsEnabled,
      roundRobinCursor: settings.roundRobinCursor,
      replicationEnabled: Boolean(settings.replicationEnabled),
      replicationCopies: settings.replicationCopies || 2,
      replicationTargetKeys: settings.replicationTargetKeys || [],
    },
  });
});

export const updateStorageSettings = asyncHandler(async (req, res) => {
  const settings = await getStorageSettingsDoc();
  for (const field of ["strategy", "fillThresholdPct", "defaultAcceptingUploads"]) {
    if (req.body[field] !== undefined) settings[field] = req.body[field];
  }
  if (req.body.primaryStorageAccountKey !== undefined) {
    const key = req.body.primaryStorageAccountKey;
    if (key !== null) {
      const account = await StorageAccount.findOne({ key, status: "active" }).select("_id").lean();
      if (!account) {
        throw new AppError("Primary storage account must exist and be active.", 400, "VALIDATION_ERROR");
      }
      settings.replicationEnabled = false;
      settings.replicationCopies = 1;
      settings.replicationTargetKeys = [];
    }
    settings.primaryStorageAccountKey = key;
  }
  for (const field of ["primaryServerUrl", "secondaryServerUrl"]) {
    if (req.body[field] !== undefined) settings[field] = req.body[field] || null;
  }
  if (req.body.rateLimits) {
    for (const [key, value] of Object.entries(req.body.rateLimits)) {
      settings.set(`rateLimits.${key}`, value);
    }
  }
  if (req.body.rateLimitExemptVaultIds !== undefined) {
    settings.rateLimitExemptVaultIds = [...new Set(req.body.rateLimitExemptVaultIds)];
  }
  if (req.body.uploadMaxFileBytesOverride !== undefined) {
    settings.uploadMaxFileBytesOverride = req.body.uploadMaxFileBytesOverride;
  }
  if (req.body.replicationEnabled !== undefined) {
    settings.replicationEnabled = Boolean(req.body.replicationEnabled);
  }
  if (req.body.replicationCopies !== undefined) {
    settings.replicationCopies = Math.min(Math.max(Number(req.body.replicationCopies) || 2, 1), 5);
  }
  if (req.body.replicationTargetKeys !== undefined) {
    settings.replicationTargetKeys = Array.isArray(req.body.replicationTargetKeys)
      ? req.body.replicationTargetKeys.map(String)
      : [];
  }
  await settings.save();
  invalidateReservedCache();
  invalidateRateLimitSettingsCache();
  await recordAdminAudit(req, {
    action: "storage_settings_updated",
    details: { fields: Object.keys(req.body) },
  });
  res.json({
    success: true,
    settings: {
      strategy: settings.strategy,
      fillThresholdPct: settings.fillThresholdPct,
      defaultAcceptingUploads: settings.defaultAcceptingUploads,
      primaryStorageAccountKey: settings.primaryStorageAccountKey || null,
      primaryServerUrl: settings.primaryServerUrl || null,
      secondaryServerUrl: settings.secondaryServerUrl || null,
      rateLimits: settings.rateLimits,
      rateLimitExemptVaultIds: settings.rateLimitExemptVaultIds || [],
      maxUploadFileBytes:
        settings.uploadMaxFileBytesOverride ?? env.maxUploadFileBytes,
      uploadMaxFileBytesOverride: settings.uploadMaxFileBytesOverride ?? null,
      defaultMaxUploadFileBytes: env.maxUploadFileBytes,
      vpsEnabled: env.vpsEnabled,
      roundRobinCursor: settings.roundRobinCursor,
      replicationEnabled: Boolean(settings.replicationEnabled),
      replicationCopies: settings.replicationCopies || 2,
      replicationTargetKeys: settings.replicationTargetKeys || [],
    },
  });
});

export const listMigrations = asyncHandler(async (_req, res) => {
  const migrations = await StorageMigration.find().sort({ createdAt: -1 }).limit(50);
  res.json({
    success: true,
    migrations: migrations.map((migration) => ({
      id: String(migration._id),
      sourceKey: migration.sourceKey,
      targetKey: migration.targetKey,
      status: migration.status,
      movedCount: migration.movedCount,
      failedCount: migration.failedCount,
      lastError: migration.lastError,
      startedBy: migration.startedBy,
      completedAt: migration.completedAt,
      createdAt: migration.createdAt,
      updatedAt: migration.updatedAt,
    })),
  });
});

export const startStorageMigration = asyncHandler(async (req, res) => {
  const migration = await startMigration({
    sourceKey: req.body.sourceKey,
    targetKey: req.body.targetKey || null,
    startedBy: req.admin.vaultId,
  });
  await recordAdminAudit(req, {
    action: "storage_migration_started",
    target: { type: "storage-migration", id: String(migration._id) },
    details: { sourceKey: migration.sourceKey, targetKey: migration.targetKey },
  });
  res.status(201).json({
    success: true,
    migration: {
      id: String(migration._id),
      sourceKey: migration.sourceKey,
      targetKey: migration.targetKey,
      status: migration.status,
    },
  });
});

export const runStorageMigration = asyncHandler(async (req, res) => {
  const result = await runNextMigrationBatch({
    migrationId: req.params.migrationId,
    budgetMs: 20000,
    maxItems: 10,
  });
  await recordAdminAudit(req, {
    action: "storage_migration_batch",
    target: { type: "storage-migration", id: req.params.migrationId },
    details: result,
  });
  res.json({ success: true, result });
});

export const cancelStorageMigration = asyncHandler(async (req, res) => {
  const migration = await StorageMigration.findById(req.params.migrationId);
  if (!migration) throw new AppError("Migration not found", 404, "MIGRATION_NOT_FOUND");
  migration.status = "cancelled";
  await migration.save();
  const source = await StorageAccount.findOne({ key: migration.sourceKey });
  if (source && source.status === "draining") {
    source.status = "readonly";
    await source.save();
  }
  await recordAdminAudit(req, {
    action: "storage_migration_cancelled",
    target: { type: "storage-migration", id: String(migration._id) },
  });
  res.json({ success: true, migration: { id: String(migration._id), status: migration.status } });
});

// ------------------------------------------------------------------ vaults

export const listVaults = asyncHandler(async (req, res) => {
  const query = req.validatedQuery ?? req.query;
  const { page, limit, skip } = pagination(query);
  const filter = {};
  if (query.status === "active") filter.destroyedAt = null;
  else if (query.status === "destroyed" || query.status === "deleted") filter.destroyedAt = { $ne: null };
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    filter.$or = [{ vaultId: pattern }, { name: pattern }];
  }

  const [vaults, total] = await Promise.all([
    Vault.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Vault.countDocuments(filter),
  ]);
  const archived = await archivedTotalsByVault(vaults.map((vault) => vault.vaultId));

  res.json({
    success: true,
    vaults: vaults.map((vault) => serializeAdminVault(vault, archived.get(vault.vaultId))),
    ...pageResult(vaults, total, page, limit),
  });
});

export const getVault = asyncHandler(async (req, res) => {
  const vault = await Vault.findOne({ vaultId: req.params.vaultId });
  if (!vault) throw new AppError("Vault not found", 404, "VAULT_NOT_FOUND");

  const [archived, grant, jobs] = await Promise.all([
    archivedTotalsByVault([vault.vaultId]),
    findActiveGrant(vault.vaultId),
    UploadJob.find({ vaultId: vault.vaultId }).sort({ updatedAt: -1 }).limit(10),
  ]);

  res.json({
    success: true,
    vault: serializeAdminVault(vault, archived.get(vault.vaultId)),
    grant: serializeGrant(grant),
    jobs: jobs.map((job) => serializeJob(job)),
  });
});

export const pinVaultStorage = asyncHandler(async (req, res) => {
  const vault = await Vault.findOne({ vaultId: req.params.vaultId });
  if (!vault) throw new AppError("Vault not found", 404, "VAULT_NOT_FOUND");
  const key = req.body.storageAccountKey || null;
  if (key) {
    const account = await StorageAccount.findOne({ key });
    if (!account) throw new AppError("Storage account not found", 404, "ACCOUNT_NOT_FOUND");
  }
  vault.storagePin = key;
  await vault.save();
  invalidateReservedCache();
  await recordAdminAudit(req, {
    action: "vault_storage_pinned",
    target: { type: "vault", id: vault.vaultId },
    details: { storageAccountKey: key },
  });
  res.json({ success: true, vault: { vaultId: vault.vaultId, storagePin: vault.storagePin } });
});

export const destroyVault = asyncHandler(async (req, res) => {
  const vault = await Vault.findOne({ vaultId: req.params.vaultId });
  if (!vault) throw new AppError("Vault not found", 404, "VAULT_NOT_FOUND");
  if (vault.destroyedAt) throw new AppError("Vault is already destroyed", 409, "VAULT_DESTROYED");

  const mediaCount = vault.media.length;
  await destroyVaultInternal({
    vault,
    via: "admin",
    reason: "admin_destroyed",
    req,
  });

  await recordAdminAudit(req, {
    action: "vault_destroyed",
    target: { type: "vault", id: vault.vaultId },
    details: { mediaCount, name: vault.name },
  });

  res.json({
    success: true,
    message: "Vault destroyed; deleted media is retained for administrators",
  });
});

export const listDeletedVaults = asyncHandler(async (req, res) => {
  const query = { ...(req.validatedQuery ?? req.query ?? {}), status: "destroyed" };
  req.validatedQuery = query;
  req.query = query;
  return listVaults(req, res);
});

export const openVaultSession = asyncHandler(async (req, res) => {
  const vault = await Vault.findOne({ vaultId: req.params.vaultId });
  if (!vault) throw new AppError("Vault not found", 404, "VAULT_NOT_FOUND");
  if (vault.destroyedAt) {
    throw new AppError("Destroyed vaults cannot be opened", 409, "VAULT_DESTROYED");
  }
  const session = await createVaultToken(vault.vaultId, {
    purpose: "session",
    amr: ["pwd", "admin_access"],
  });
  await recordAdminAudit(req, {
    action: "admin_vault_opened",
    target: { type: "vault", id: vault.vaultId },
    details: { name: vault.name },
  });
  res.json({
    success: true,
    vault: normalizeVault(vault),
    token: session.token,
    expiresAt: session.expiresAt,
  });
});

// ----------------------------------------------------------------- archive

function archiveListResponse({ query, req, res, defaultFilter }) {
  const { page, limit, skip } = pagination(query);
  const filter = defaultFilter || {};
  if (query.vaultId) filter.vaultId = query.vaultId;
  if (query.status && query.status !== "all") filter.status = query.status;
  else if (!query.status && !defaultFilter) filter.status = "archived";
  if (query.moveState && query.moveState !== "all") filter.moveState = query.moveState;
  if (query.deletedVia && query.deletedVia !== "all") filter.deletedVia = query.deletedVia;
  if (query.search) filter.name = new RegExp(escapeRegex(query.search), "i");

  const sort =
    query.sort === "oldest"
      ? { deletedAt: 1 }
      : query.sort === "largest"
        ? { sizeBytes: -1 }
        : { deletedAt: -1 };

  return Promise.all([
    ArchivedMedia.find(filter).sort(sort).skip(skip).limit(limit),
    ArchivedMedia.countDocuments(filter),
  ]).then(([items, total]) => {
    res.json({
      success: true,
      items: items.map(serializeArchivedMedia),
      ...pageResult(items, total, page, limit),
    });
  });
}

export const listArchive = asyncHandler(async (req, res) => {
  const query = req.validatedQuery ?? req.query;
  const defaultFilter =
    query.status === "all"
      ? { status: { $in: ["archived", "deleted"] } }
      : null;
  return archiveListResponse({ query, req, res, defaultFilter });
});

export const listDeletedMedia = asyncHandler(async (req, res) => {
  const query = req.validatedQuery ?? req.query;
  const defaultFilter =
    query.status === "all"
      ? { status: { $in: ["archived", "deleted", "restored"] } }
      : { status: { $in: ["archived", "deleted"] } };
  return archiveListResponse({ query, req, res, defaultFilter });
});

// ---------------------------------------------------------------- backups

export const getBackups = asyncHandler(async (req, res) => {
  const query = req.validatedQuery ?? req.query;
  const result = await listBackups({ page: query.page, limit: query.limit });
  res.json({ success: true, ...result });
});

export const createManualBackup = asyncHandler(async (req, res) => {
  const backup = await createBackup({
    note: req.body?.note || "",
    createdBy: req.admin.vaultId,
  });
  await recordAdminAudit(req, {
    action: "manual_backup_created",
    target: { type: "backup", id: backup.backupId },
    details: {
      note: backup.note,
      vaultCount: backup.vaultCount,
      mediaCount: backup.mediaCount,
      sizeBytes: backup.sizeBytes,
    },
  });
  res.status(201).json({ success: true, backup });
});

export const downloadBackup = asyncHandler(async (req, res) => {
  const backup = await getBackup(req.params.backupId, { includePayload: true });
  if (!backup) throw new AppError("Backup not found", 404, "BACKUP_NOT_FOUND");
  await recordAdminAudit(req, {
    action: "manual_backup_downloaded",
    target: { type: "backup", id: backup.backupId },
  });
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="media-vault-backup-${backup.backupId}.json"`,
  );
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.json({
    success: true,
    exportedAt: new Date().toISOString(),
    ...backup,
  });
});

export const removeBackup = asyncHandler(async (req, res) => {
  const deleted = await deleteBackup(req.params.backupId);
  if (!deleted) throw new AppError("Backup not found", 404, "BACKUP_NOT_FOUND");
  await recordAdminAudit(req, {
    action: "manual_backup_deleted",
    target: { type: "backup", id: req.params.backupId },
  });
  res.json({ success: true });
});

export const getArchiveItem = asyncHandler(async (req, res) => {
  const item = await ArchivedMedia.findById(req.params.archivedId);
  if (!item) throw new AppError("Archived item not found", 404, "ARCHIVE_NOT_FOUND");
  res.json({ success: true, item: serializeArchivedMedia(item) });
});

export const getArchiveAccess = asyncHandler(async (req, res) => {
  const item = await ArchivedMedia.findById(req.params.archivedId);
  if (!item) throw new AppError("Archived item not found", 404, "ARCHIVE_NOT_FOUND");
  const mode = (req.validatedQuery ?? req.query).mode === "download" ? "download" : "view";
  const access = await resolveArchiveAccess({
    archived: item,
    grant: {
      all: true,
      allowView: true,
      allowDownload: true,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    },
    mode,
  });
  await recordAdminAudit(req, {
    action: mode === "download" ? "archive_downloaded" : "archive_viewed",
    target: { type: "archived-media", id: String(item._id) },
    details: { name: item.name, vaultId: item.vaultId },
  });
  res.json({ success: true, access });
});

export const restoreArchiveItem = asyncHandler(async (req, res) => {
  const item = await ArchivedMedia.findById(req.params.archivedId);
  if (!item) throw new AppError("Archived item not found", 404, "ARCHIVE_NOT_FOUND");
  const restored = await restoreArchivedMedia(item, { req });
  await recordAdminAudit(req, {
    action: "archive_restored",
    target: { type: "archived-media", id: String(item._id) },
    details: { name: item.name, vaultId: item.vaultId },
  });
  res.json({ success: true, item: restored });
});

export const listArchiveRequests = asyncHandler(async (req, res) => {
  const query = req.validatedQuery ?? req.query;
  const { page, limit, skip } = pagination(query);
  const filter = {};
  if (query.vaultId) filter.vaultId = query.vaultId;
  if (query.status && query.status !== "all") filter.status = query.status;
  const [requests, total] = await Promise.all([
    ArchiveRequest.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    ArchiveRequest.countDocuments(filter),
  ]);
  res.json({
    success: true,
    requests: requests.map(serializeRequest),
    ...pageResult(requests, total, page, limit),
  });
});

export const approveArchiveRequest = asyncHandler(async (req, res) => {
  const request = await ArchiveRequest.findOne({
    _id: req.params.requestId,
    status: "pending",
  });
  if (!request) throw new AppError("Pending request not found", 404, "REQUEST_NOT_FOUND");

  const body = req.body || {};
  const requestedScope = request.scope || { type: "all", archivedIds: [] };
  const all = body.all !== undefined ? Boolean(body.all) : requestedScope.type === "all";
  const archivedIds = Array.isArray(body.archivedIds)
    ? body.archivedIds
    : requestedScope.type === "selected"
      ? requestedScope.archivedIds || []
      : [];

  if (!all && !archivedIds.length) {
    throw new AppError("Select at least one archived item to grant", 400, "VALIDATION_ERROR");
  }

  if (!all) {
    const count = await ArchivedMedia.countDocuments({
      _id: { $in: archivedIds },
      vaultId: request.vaultId,
      status: "archived",
    });
    if (count !== archivedIds.length) {
      throw new AppError("One or more archived items are invalid", 400, "VALIDATION_ERROR");
    }
  }

  const durationDays = Math.min(
    Math.max(Number(body.durationDays) || 7, 1),
    env.archiveAccessMaxDays,
  );
  const expiresAt = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000);

  const grant = await ArchiveGrant.create({
    vaultId: request.vaultId,
    requestId: String(request._id),
    all,
    archivedIds: all ? [] : archivedIds,
    allowView: body.allowView !== false,
    allowDownload: Boolean(body.allowDownload),
    startsAt: new Date(),
    expiresAt,
    approvedBy: req.admin.vaultId,
  });

  request.status = "approved";
  request.decidedBy = req.admin.vaultId;
  request.decisionNote = body.decisionNote || null;
  request.decidedAt = new Date();
  request.grantId = String(grant._id);
  await request.save();

  await recordAdminAudit(req, {
    action: "archive_request_approved",
    target: { type: "archive-request", id: String(request._id) },
    details: {
      vaultId: request.vaultId,
      all,
      count: all ? "all" : archivedIds.length,
      allowDownload: grant.allowDownload,
      durationDays,
    },
  });

  res.status(201).json({ success: true, grant: serializeGrant(grant), request: serializeRequest(request) });
});

export const rejectArchiveRequest = asyncHandler(async (req, res) => {
  const request = await ArchiveRequest.findOne({
    _id: req.params.requestId,
    status: "pending",
  });
  if (!request) throw new AppError("Pending request not found", 404, "REQUEST_NOT_FOUND");
  request.status = "rejected";
  request.decidedBy = req.admin.vaultId;
  request.decisionNote = req.body?.decisionNote || null;
  request.decidedAt = new Date();
  await request.save();
  await recordAdminAudit(req, {
    action: "archive_request_rejected",
    target: { type: "archive-request", id: String(request._id) },
    details: { vaultId: request.vaultId },
  });
  res.json({ success: true, request: serializeRequest(request) });
});

export const listArchiveGrants = asyncHandler(async (req, res) => {
  const query = req.validatedQuery ?? req.query;
  const { page, limit, skip } = pagination(query);
  const filter = {};
  if (query.vaultId) filter.vaultId = query.vaultId;
  if (query.active === "true") {
    filter.revokedAt = null;
    filter.expiresAt = { $gt: new Date() };
  } else if (query.active === "false") {
    filter.$or = [{ revokedAt: { $ne: null } }, { expiresAt: { $lte: new Date() } }];
  }
  const [grants, total] = await Promise.all([
    ArchiveGrant.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    ArchiveGrant.countDocuments(filter),
  ]);
  res.json({
    success: true,
    grants: grants.map(serializeGrant),
    ...pageResult(grants, total, page, limit),
  });
});

export const revokeArchiveGrant = asyncHandler(async (req, res) => {
  const grant = await ArchiveGrant.findById(req.params.grantId);
  if (!grant) throw new AppError("Grant not found", 404, "GRANT_NOT_FOUND");
  grant.revokedAt = new Date();
  grant.revokedBy = req.admin.vaultId;
  await grant.save();
  await recordAdminAudit(req, {
    action: "archive_grant_revoked",
    target: { type: "archive-grant", id: String(grant._id) },
    details: { vaultId: grant.vaultId },
  });
  res.json({ success: true, grant: serializeGrant(grant) });
});

// -------------------------------------------------------------------- jobs

export const listJobs = asyncHandler(async (req, res) => {
  const query = req.validatedQuery ?? req.query;
  const { page, limit, skip } = pagination(query);
  const filter = {};
  if (query.vaultId) filter.vaultId = query.vaultId;
  if (query.status && query.status !== "all") {
    const statuses = String(query.status).split(",").filter(Boolean);
    filter.status = statuses.length > 1 ? { $in: statuses } : statuses[0];
  }
  const [jobs, total] = await Promise.all([
    UploadJob.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(limit),
    UploadJob.countDocuments(filter),
  ]);
  res.json({
    success: true,
    jobs: jobs.map((job) => serializeJob(job)),
    ...pageResult(jobs, total, page, limit),
  });
});

export const cancelUploadJob = asyncHandler(async (req, res) => {
  const job = await UploadJob.findOne({ jobId: req.params.jobId });
  if (!job) throw new AppError("Upload job not found", 404, "JOB_NOT_FOUND");
  const serialized = await cancelJob(job.jobId, job.vaultId);
  await recordAdminAudit(req, {
    action: "upload_job_cancelled",
    target: { type: "upload-job", id: job.jobId },
    details: { vaultId: job.vaultId },
  });
  res.json({ success: true, job: serialized });
});

export const runSweep = asyncHandler(async (req, res) => {
  const summary = await sweep({ budgetMs: 25000, finalizeLimit: 25 });
  await recordAdminAudit(req, { action: "sweeper_run", details: summary });
  res.json({ success: true, summary });
});

// --------------------------------------------------------------- db + audit

export const getDbStats = asyncHandler(async (_req, res) => {
  const stats = await getDatabaseStats();
  res.json({ success: true, stats });
});

export const cleanupDb = asyncHandler(async (req, res) => {
  const result = await cleanupEphemeralData();
  await recordAdminAudit(req, { action: "db_cleanup", details: result });
  res.json({ success: true, result });
});

export const getAudit = asyncHandler(async (req, res) => {
  const query = req.validatedQuery ?? req.query;
  const result = await listAdminAudit({
    page: query.page,
    limit: query.limit,
    action: query.action,
    adminVaultId: query.adminVaultId,
  });
  res.json({ success: true, ...result });
});

export const getHealth = asyncHandler(async (_req, res) => {
  const accounts = await StorageAccount.find().select("key label status health usageSnapshot").lean();
  res.json({
    success: true,
    health: {
      accounts: accounts.map((account) => ({
        key: account.key,
        label: account.label,
        status: account.status,
        health: account.health || { state: "ok" },
        usage: account.usageSnapshot || null,
      })),
      checkedAt: new Date().toISOString(),
    },
  });
});
