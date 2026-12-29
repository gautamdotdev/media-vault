import { ArchivedMedia } from "../models/ArchivedMedia.js";
import { ArchiveGrant } from "../models/ArchiveGrant.js";
import { ArchiveRequest } from "../models/ArchiveRequest.js";
import { Vault } from "../models/Vault.js";
import { env } from "../config/config.js";
import { buildRequestContext } from "../utils/requestContext.js";
import { formatBytes, parseSizeToBytes, uuid } from "../utils/id.js";
import { recordActivity } from "../utils/activityLog.js";
import {
  privateDownloadUrl,
  renameAsset,
  signedDeliveryUrl,
  uploadFromUrl,
} from "./cloudinaryClient.js";
import { deleteProviderAsset } from "./providerClient.js";
import { adjustAccountCounters } from "./storageAccountService.js";
import { AppError } from "../utils/errors.js";

const ARCHIVE_PREFIX = "media-vault-archive";

/**
 * Move media from a vault into the admin-only archive.
 * Order matters: insert archive records first, then remove from the vault.
 * A crash in between leaves an idempotent duplicate, never a loss.
 */
export async function archiveMedia({
  vault,
  mediaItems,
  via = "user_delete",
  batchId = null,
  req = null,
  keepInPlace = false,
  deleteFromStorage = false,
}) {
  if (!mediaItems?.length) return { archived: [], skipped: 0 };

  const context = req ? buildRequestContext(req) : { ip: null, device: {} };
  const batch = batchId || uuid();
  const now = new Date();

  const docs = mediaItems.map((media) => {
    const sizeBytes =
      Number(media.sizeBytes) || parseSizeToBytes(media.size) || 0;
    const originalPublicId = media.cloudinaryPublicId || null;
    return {
      vaultId: vault.vaultId,
      vaultName: vault.name,
      originalMediaId: media._id.toString(),
      type: media.type,
      name: media.name,
      size: media.size || formatBytes(sizeBytes),
      sizeBytes,
      date: media.date || now.toISOString(),
      duration: media.duration || null,
      format: media.format || null,
      originalUrl: media.url || null,
      originalPublicId,
      archivedPublicId: keepInPlace
        ? originalPublicId || `deleted/${vault.vaultId}/${uuid()}`
        : `${ARCHIVE_PREFIX}/${vault.vaultId}/${uuid()}`,
      storageAccountKey: media.storageAccountKey || "default",
      replicas: media.replicas || [],
      resourceType: media.resourceType || media.type,
      moveState: keepInPlace ? "kept" : originalPublicId ? "pending" : "moved",
      storageDeleteStatus: deleteFromStorage ? "pending" : null,
      deletedAt: now,
      deletedVia: via,
      deleteBatchId: batch,
      deletedBy: {
        deviceId: context.device?.deviceId || null,
        ip: context.ip || null,
      },
      status: keepInPlace ? "deleted" : "archived",
    };
  });

  let inserted = [];
  for (const doc of docs) {
    try {
      const created = await ArchivedMedia.create(doc);
      inserted.push(created);
    } catch (error) {
      // Duplicate key = already archived (double delete from two devices).
      if (error?.code !== 11000) throw error;
    }
  }

  let recordsForDeletion = [];
  if (deleteFromStorage) {
    recordsForDeletion = await ArchivedMedia.find({
      vaultId: vault.vaultId,
      originalMediaId: { $in: mediaItems.map((media) => media._id.toString()) },
    });
    const recordsByMediaId = new Map(recordsForDeletion.map((record) => [record.originalMediaId, record]));
    const deletionFailures = [];
    for (const media of mediaItems) {
      const record = recordsByMediaId.get(media._id.toString());
      if (!record) {
        deletionFailures.push(`${media.name}: archive record was not created`);
        continue;
      }
      const assets = [
        {
          storageAccountKey: media.storageAccountKey || "default",
          publicId: media.cloudinaryPublicId,
          resourceType: media.resourceType || media.type,
        },
        ...(media.replicas || []).map((replica) => ({
          storageAccountKey: replica.storageAccountKey || "default",
          publicId: replica.publicId,
          resourceType: replica.resourceType || media.resourceType || media.type,
        })),
      ].filter((asset) => asset.publicId);
      const uniqueAssets = [
        ...new Map(
          assets.map((asset) => [
            `${asset.storageAccountKey}:${asset.publicId}`,
            asset,
          ]),
        ).values(),
      ];

      try {
        for (const asset of uniqueAssets) {
          await deleteProviderAsset(asset.storageAccountKey, asset.publicId, {
            resourceType: asset.resourceType,
          });
        }
        await ArchivedMedia.updateOne(
          { _id: record._id },
          {
            $set: {
              storageDeleteStatus: "deleted",
              storageDeletedAt: new Date(),
              storageDeleteError: null,
              originalUrl: null,
            },
          },
        );
      } catch (error) {
        const message = String(error?.message || "Provider deletion failed").slice(0, 500);
        await ArchivedMedia.updateOne(
          { _id: record._id },
          { $set: { storageDeleteStatus: "failed", storageDeleteError: message } },
        );
        deletionFailures.push(`${media.name}: ${message}`);
      }
    }
    if (deletionFailures.length) {
      throw new AppError(
        `Could not permanently delete ${deletionFailures.length} item(s) from storage. They remain in Trash; retry after fixing the storage issue.`,
        502,
        "STORAGE_DELETE_FAILED",
        { failures: deletionFailures },
      );
    }
  }

  const mediaIds = mediaItems.map((media) => media._id);
  const idStrings = mediaItems.map((media) => media._id.toString());

  await Vault.updateOne(
    { vaultId: vault.vaultId },
    {
      $pull: {
        media: { _id: { $in: mediaIds } },
        "shareConfig.sharedIds": { $in: idStrings },
      },
    },
  );

  const perAccount = new Map();
  const accountingDocs = deleteFromStorage ? recordsForDeletion : inserted;
  for (const doc of accountingDocs) {
    const add = (key, values) => {
      const current = perAccount.get(key) || {};
      for (const [field, value] of Object.entries(values)) {
        current[field] = (current[field] || 0) + value;
      }
      perAccount.set(key, current);
    };
    if (deleteFromStorage) {
      add(doc.storageAccountKey, {
        trackedBytes: -doc.sizeBytes,
        assetCount: -1,
      });
      for (const replica of doc.replicas || []) {
        add(replica.storageAccountKey, {
          trackedBytes: -(Number(replica.sizeBytes) || 0),
          assetCount: -1,
          replicaBytes: -(Number(replica.sizeBytes) || 0),
          replicaCount: -1,
        });
      }
    } else {
      add(doc.storageAccountKey, {
        trackedBytes: -doc.sizeBytes,
        assetCount: -1,
        archivedBytes: doc.sizeBytes,
        archivedCount: 1,
      });
    }
  }
  await Promise.all(
    [...perAccount.entries()].map(([key, counters]) => adjustAccountCounters(key, counters)),
  );

  if (req) {
    await recordActivity(req, {
      vaultId: vault.vaultId,
      action: keepInPlace ? "media_deleted" : "media_archived",
      category: "media",
      severity: "warning",
      status: "success",
      summary: keepInPlace
        ? `${inserted.length} item${inserted.length === 1 ? "" : "s"} deleted`
        : `${inserted.length} item${inserted.length === 1 ? "" : "s"} moved to the secure archive`,
      details: {
        count: inserted.length,
        via,
        batchId: batch,
        items: mediaItems.slice(0, 10).map((media) => media.name),
      },
    });
  }

  // Best-effort move to authenticated delivery. Vault-destruction records keep
  // their original object in place for administrator recovery.
  if (!keepInPlace) {
    void processArchiveMoves({ limit: 10, budgetMs: 6000 }).catch(() => {});
  }

  return { archived: inserted, batchId: batch, skipped: docs.length - inserted.length };
}

function archivedResourceType(doc) {
  if (doc.resourceType === "video") return "video";
  if (doc.resourceType === "raw") return "raw";
  return "image";
}

export async function processArchiveMoves({ limit = 10, budgetMs = 6000 } = {}) {
  const startedAt = Date.now();
  const items = await ArchivedMedia.find({
    moveState: { $in: ["pending", "failed"] },
    moveAttempts: { $lt: 5 },
  })
    .sort({ deletedAt: 1 })
    .limit(Math.min(limit, 25));

  let moved = 0;
  let failed = 0;

  for (const item of items) {
    if (Date.now() - startedAt > budgetMs) break;
    if (!item.originalPublicId || item.moveState === "kept") {
      item.moveState = "kept";
      await item.save();
      continue;
    }
    try {
      await renameAsset(item.storageAccountKey, item.originalPublicId, item.archivedPublicId, {
        resourceType: archivedResourceType(item),
      });
      item.moveState = "moved";
      item.moveError = null;
      item.moveAttempts += 1;
      await item.save();
      moved += 1;
    } catch (error) {
      item.moveAttempts += 1;
      item.moveError = String(error.message || "Move failed").slice(0, 500);
      // "Already exists at target" is success for our purposes.
      if (/already exists|same public id/i.test(item.moveError)) {
        item.moveState = "moved";
        item.moveError = null;
      } else {
        item.moveState = item.moveAttempts >= 5 ? "failed" : "pending";
      }
      await item.save();
      failed += 1;
    }
  }

  return { processed: items.length, moved, failed };
}

export async function findActiveGrant(vaultId) {
  return ArchiveGrant.findOne({
    vaultId,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  }).sort({ expiresAt: -1 });
}

export function grantCovers(grant, archivedId) {
  if (!grant) return false;
  if (grant.all) return true;
  return (grant.archivedIds || []).some((id) => String(id) === String(archivedId));
}

export async function resolveArchiveAccess({ archived, grant, mode = "view" }) {
  if (archived?.storageDeleteStatus === "deleted") {
    throw new AppError("This media was permanently deleted from storage.", 410, "MEDIA_PERMANENTLY_DELETED");
  }
  if (!grant) throw new AppError("No active backup access grant", 403, "GRANT_REQUIRED");
  if (!grantCovers(grant, archived._id)) {
    throw new AppError("This item is not covered by your access grant", 403, "GRANT_SCOPE");
  }
  if (mode === "download" && !grant.allowDownload) {
    throw new AppError("This grant allows viewing only", 403, "DOWNLOAD_NOT_ALLOWED");
  }
  if (mode === "view" && !grant.allowView && !grant.allowDownload) {
    throw new AppError("This grant does not allow viewing", 403, "VIEW_NOT_ALLOWED");
  }

  // Records kept in place for vault destruction still point at the original object.
  if (archived.moveState === "kept" && archived.originalUrl) {
    return {
      url: archived.originalUrl,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      style: "original",
    };
  }

  const ttlMs = env.archiveUrlTtlSeconds * 1000;
  const grantRemaining = new Date(grant.expiresAt).getTime() - Date.now();
  const expiresAt = new Date(Date.now() + Math.max(1000, Math.min(ttlMs, grantRemaining)));

  let url;
  let style = "private_download";
  try {
    url = await privateDownloadUrl(
      archived.storageAccountKey,
      archived.archivedPublicId,
      archived.format,
      {
        resourceType: archivedResourceType(archived),
        attachment: mode === "download",
        expiresAt,
      },
    );
  } catch {
    style = "signed_delivery";
    url = await signedDeliveryUrl(archived.storageAccountKey, archived.archivedPublicId, {
      resourceType: archivedResourceType(archived),
    });
  }

  return { url, expiresAt: expiresAt.toISOString(), style };
}

export async function recordArchiveAccess({ archived, grant, mode, req, vaultId }) {
  await ArchiveGrant.updateOne(
    { _id: grant._id },
    { $inc: { accessCount: 1 }, $set: { lastAccessAt: new Date() } },
  );
  if (req) {
    await recordActivity(req, {
      vaultId,
      action: mode === "download" ? "archive_downloaded" : "archive_viewed",
      category: "media",
      severity: "info",
      status: "success",
      summary:
        mode === "download"
          ? `Archived backup downloaded — ${archived.name}`
          : `Archived backup viewed — ${archived.name}`,
      details: { archivedId: String(archived._id), name: archived.name },
    });
  }
}

export async function archiveSummary(vaultId) {
  const [totals] = await ArchivedMedia.aggregate([
    { $match: { vaultId, status: "archived" } },
    {
      $group: {
        _id: null,
        count: { $sum: 1 },
        bytes: { $sum: "$sizeBytes" },
        oldest: { $min: "$deletedAt" },
        newest: { $max: "$deletedAt" },
      },
    },
  ]);
  const grant = await findActiveGrant(vaultId);
  const pendingRequest = await ArchiveRequest.findOne({ vaultId, status: "pending" });
  return {
    count: totals?.count || 0,
    bytes: totals?.bytes || 0,
    oldest: totals?.oldest || null,
    newest: totals?.newest || null,
    grant: grant ? serializeGrant(grant) : null,
    pendingRequest: pendingRequest ? serializeRequest(pendingRequest) : null,
  };
}

export function serializeArchivedMedia(doc) {
  if (!doc) return null;
  const source = typeof doc.toObject === "function" ? doc.toObject() : doc;
  return {
    id: String(source._id),
    vaultId: source.vaultId,
    vaultName: source.vaultName || null,
    originalMediaId: source.originalMediaId,
    type: source.type,
    name: source.name,
    size: source.size,
    sizeBytes: source.sizeBytes || 0,
    date: source.date,
    duration: source.duration || null,
    format: source.format || null,
    resourceType: source.resourceType || source.type,
    storageAccountKey: source.storageAccountKey || "default",
    moveState: source.moveState || "moved",
    moveAttempts: source.moveAttempts || 0,
    moveError: source.moveError || null,
    deletedAt: source.deletedAt,
    deletedVia: source.deletedVia,
    deleteBatchId: source.deleteBatchId || null,
    status: source.status || "archived",
    storageDeleteStatus: source.storageDeleteStatus || null,
    storageDeletedAt: source.storageDeletedAt || null,
    storageDeleteError: source.storageDeleteError || null,
    replicas: source.replicas || [],
    originalUrl: source.originalUrl || null,
    originalPublicId: source.originalPublicId || null,
    restoredAt: source.restoredAt || null,
    createdAt: source.createdAt,
  };
}

export async function listArchiveForVault(
  vaultId,
  { page = 1, limit = 25, search = "", type = "all", ids = null } = {},
) {
  const filter = { vaultId, status: "archived" };
  if (Array.isArray(ids)) {
    if (!ids.length) {
      return {
        items: [],
        pagination: { page: 1, limit: Math.min(Math.max(Number(limit) || 25, 1), 100), total: 0, totalPages: 1, hasMore: false },
      };
    }
    filter._id = { $in: ids };
  }
  if (type === "image" || type === "video") filter.type = type;
  if (search) {
    filter.name = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  }
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const safePage = Math.max(Number(page) || 1, 1);
  const [items, total] = await Promise.all([
    ArchivedMedia.find(filter)
      .sort({ deletedAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit),
    ArchivedMedia.countDocuments(filter),
  ]);
  return {
    items: items.map(serializeArchivedMedia),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      hasMore: safePage * safeLimit < total,
    },
  };
}

export async function restoreArchivedMedia(archived, { req = null, targetAccountKey = null } = {}) {
  if (!archived || !["archived", "deleted"].includes(archived.status)) {
    throw new AppError("Deleted item not found", 404, "ARCHIVE_NOT_FOUND");
  }
  if (archived.storageDeleteStatus === "deleted") {
    throw new AppError("This media was permanently deleted from storage and cannot be restored.", 410, "MEDIA_PERMANENTLY_DELETED");
  }
  const vault = await Vault.findOne({ vaultId: archived.vaultId, destroyedAt: null });
  if (!vault) {
    throw new AppError("The original vault no longer exists", 409, "VAULT_NOT_FOUND");
  }

  // Records kept in place still point at the original object; restore the
  // metadata directly without re-uploading or moving the file.
  if (archived.moveState === "kept" && archived.originalUrl) {
    const sizeBytes = archived.sizeBytes || 0;
    await Vault.updateOne(
      { vaultId: vault.vaultId, destroyedAt: null },
      {
        $push: {
          media: {
            $each: [
              {
                type: archived.type,
                name: archived.name,
                size: archived.size || formatBytes(sizeBytes),
                sizeBytes,
                date: new Date().toISOString(),
                starred: false,
                url: archived.originalUrl,
                cloudinaryPublicId: archived.originalPublicId || null,
                storageAccountKey: archived.storageAccountKey || "default",
                replicas: archived.replicas || [],
                resourceType: archived.resourceType || archived.type,
                format: archived.format || null,
                width: null,
                height: null,
                uploadJobId: null,
              },
            ],
            $position: 0,
          },
        },
      },
    );
    archived.status = "restored";
    archived.restoredAt = new Date();
    await archived.save();
    await adjustAccountCounters(archived.storageAccountKey, {
      archivedBytes: -sizeBytes,
      archivedCount: -1,
      trackedBytes: sizeBytes,
      assetCount: 1,
    });
    if (req) {
      await recordActivity(req, {
        vaultId: vault.vaultId,
        action: "archive_restored",
        category: "media",
        severity: "warning",
        status: "success",
        summary: `Deleted media restored — ${archived.name}`,
        details: { archivedId: String(archived._id), name: archived.name },
      });
    }
    return serializeArchivedMedia(archived);
  }

  // The asset was moved to `authenticated` delivery. Fetch it through a signed
  // URL and re-upload it to the vault's active storage account.
  const access = await resolveArchiveAccess({
    archived,
    grant: { all: true, allowView: true, allowDownload: true, expiresAt: new Date(Date.now() + 60000) },
    mode: "download",
  });
  const targetKey = targetAccountKey || vault.storageAccountKey || archived.storageAccountKey || "default";
  const result = await uploadFromUrl(targetKey, access.url, {
    public_id: archived.originalPublicId || `media-vault/${vault.vaultId}/${uuid()}`,
    resource_type: archivedResourceType(archived),
  });

  const sizeBytes = Number(result.bytes) || archived.sizeBytes || 0;
  await Vault.updateOne(
    { vaultId: vault.vaultId, destroyedAt: null },
    {
      $push: {
        media: {
          $each: [
            {
              type: archived.type,
              name: archived.name,
              size: archived.size || formatBytes(sizeBytes),
              sizeBytes,
              date: new Date().toISOString(),
              starred: false,
              url: result.secure_url || null,
              cloudinaryPublicId: result.public_id,
              storageAccountKey: targetKey,
              resourceType: archivedResourceType(archived),
              format: result.format || archived.format || null,
              width: result.width || null,
              height: result.height || null,
              uploadJobId: null,
            },
          ],
          $position: 0,
        },
      },
    },
  );

  archived.status = "restored";
  archived.restoredAt = new Date();
  await archived.save();

  await adjustAccountCounters(archived.storageAccountKey, {
    archivedBytes: -(archived.sizeBytes || 0),
    archivedCount: -1,
  });
  await adjustAccountCounters(targetKey, {
    trackedBytes: sizeBytes,
    assetCount: 1,
  });

  if (req) {
    await recordActivity(req, {
      vaultId: vault.vaultId,
      action: "archive_restored",
      category: "media",
      severity: "warning",
      status: "success",
      summary: `Archived backup restored — ${archived.name}`,
      details: { archivedId: String(archived._id), name: archived.name },
    });
  }

  return serializeArchivedMedia(archived);
}

export function serializeGrant(grant) {
  if (!grant) return null;
  const source = typeof grant.toObject === "function" ? grant.toObject() : grant;
  return {
    id: String(source._id),
    vaultId: source.vaultId,
    requestId: source.requestId,
    all: Boolean(source.all),
    archivedIds: source.archivedIds || [],
    allowView: Boolean(source.allowView),
    allowDownload: Boolean(source.allowDownload),
    startsAt: source.startsAt,
    expiresAt: source.expiresAt,
    revokedAt: source.revokedAt,
    accessCount: source.accessCount || 0,
    lastAccessAt: source.lastAccessAt || null,
  };
}

export function serializeRequest(request) {
  if (!request) return null;
  const source = typeof request.toObject === "function" ? request.toObject() : request;
  return {
    id: String(source._id),
    vaultId: source.vaultId,
    scope: source.scope || { type: "all", archivedIds: [] },
    note: source.note || "",
    status: source.status,
    decidedBy: source.decidedBy,
    decisionNote: source.decisionNote,
    decidedAt: source.decidedAt,
    grantId: source.grantId,
    createdAt: source.createdAt,
  };
}

export { archivedResourceType, ARCHIVE_PREFIX };
