import { StorageMigration } from "../models/StorageMigration.js";
import { StorageAccount } from "../models/StorageAccount.js";
import { Vault } from "../models/Vault.js";
import { ArchivedMedia } from "../models/ArchivedMedia.js";
import { uploadFromUrl } from "./cloudinaryClient.js";
import { pickAccountForMigration } from "./storageRouter.js";
import { adjustAccountCounters } from "./storageAccountService.js";
import { AppError } from "../utils/errors.js";

/**
 * Cross-account migration.
 *
 * Cloudinary cannot rename between accounts, so each asset is re-uploaded from
 * its current URL. The source asset is intentionally left untouched — draining
 * never frees the source quota, and that is stated in the admin UI.
 */
export async function startMigration({ sourceKey, targetKey = null, startedBy = null }) {
  const source = await StorageAccount.findOne({ key: sourceKey });
  if (!source) throw new AppError("Source account not found", 404, "ACCOUNT_NOT_FOUND");

  const target = targetKey || (await pickAccountForMigration({ excludeKey: sourceKey }));
  if (!target) {
    throw new AppError(
      "No other account has enough capacity to receive migrated media",
      409,
      "NO_TARGET_CAPACITY",
    );
  }
  if (sourceKey === target) {
    throw new AppError("Source and target must differ", 400, "VALIDATION_ERROR");
  }

  const migration = await StorageMigration.create({
    sourceKey,
    targetKey: target,
    status: "pending",
    startedBy,
  });

  source.status = "draining";
  await source.save();

  return migration;
}

async function migrateLiveMedia(migration) {
  const vault = await Vault.findOne({
    "media.storageAccountKey": migration.sourceKey,
    destroyedAt: null,
  });
  if (!vault) return null;

  const media = vault.media.find((item) => (item.storageAccountKey || "default") === migration.sourceKey);
  if (!media) return null;

  const sourceUrl = media.url;
  if (!sourceUrl) return { skipped: true };

  const result = await uploadFromUrl(migration.targetKey, sourceUrl, {
    public_id: `${media.cloudinaryPublicId || `media-vault/${vault.vaultId}/${media._id}`}`,
    resource_type: media.resourceType === "video" ? "video" : "image",
  });

  const previous = {
    storageAccountKey: media.storageAccountKey,
    publicId: media.cloudinaryPublicId,
    url: media.url,
  };

  await Vault.updateOne(
    { vaultId: vault.vaultId, "media._id": media._id },
    {
      $set: {
        "media.$.storageAccountKey": migration.targetKey,
        "media.$.cloudinaryPublicId": result.public_id,
        "media.$.url": result.secure_url,
        "media.$.migratedFrom": previous,
      },
    },
  );

  await adjustAccountCounters(migration.sourceKey, {
    trackedBytes: -(media.sizeBytes || 0),
    assetCount: -1,
    supersededCount: 1,
  });
  await adjustAccountCounters(migration.targetKey, {
    trackedBytes: media.sizeBytes || 0,
    assetCount: 1,
  });

  return { skipped: false, vaultId: vault.vaultId, mediaId: String(media._id) };
}

async function migrateArchivedMedia(migration) {
  const archived = await ArchivedMedia.findOne({
    storageAccountKey: migration.sourceKey,
    status: "archived",
  });
  if (!archived) return null;

  const sourceUrl = archived.originalUrl;
  if (!sourceUrl) return { skipped: true };

  const result = await uploadFromUrl(migration.targetKey, sourceUrl, {
    public_id: archived.archivedPublicId,
    resource_type: archived.resourceType === "video" ? "video" : "image",
  });

  await ArchivedMedia.updateOne(
    { _id: archived._id },
    {
      $set: {
        storageAccountKey: migration.targetKey,
        originalUrl: result.secure_url,
        migratedFrom: {
          storageAccountKey: archived.storageAccountKey,
          publicId: archived.archivedPublicId,
        },
      },
    },
  );

  await adjustAccountCounters(migration.sourceKey, {
    archivedBytes: -(archived.sizeBytes || 0),
    archivedCount: -1,
    supersededCount: 1,
  });
  await adjustAccountCounters(migration.targetKey, {
    archivedBytes: archived.sizeBytes || 0,
    archivedCount: 1,
  });

  return { skipped: false, archivedId: String(archived._id) };
}

/**
 * Advance a migration by a small, time-budgeted batch. Safe to call from the
 * lazy sweep, a cron job, or an admin button.
 */
export async function runNextMigrationBatch({ migrationId = null, budgetMs = 5000, maxItems = 5 } = {}) {
  const query = migrationId
    ? { _id: migrationId }
    : { status: { $in: ["pending", "running"] } };
  const migration = await StorageMigration.findOne(query).sort({ updatedAt: 1 });
  if (!migration) return { moved: 0, done: true };

  migration.status = "running";
  await migration.save();

  const startedAt = Date.now();
  let moved = 0;
  let processed = 0;

  while (processed < maxItems && Date.now() - startedAt < budgetMs) {
    let outcome = null;
    try {
      outcome = await migrateLiveMedia(migration);
      if (!outcome) outcome = await migrateArchivedMedia(migration);
    } catch (error) {
      migration.failedCount += 1;
      migration.lastError = String(error.message || "Migration failed").slice(0, 500);
      await migration.save();
      break;
    }

    if (!outcome) {
      migration.status = "completed";
      migration.completedAt = new Date();
      await migration.save();
      const source = await StorageAccount.findOne({ key: migration.sourceKey });
      if (source && source.status === "draining") {
        source.status = "readonly";
        await source.save();
      }
      return { moved, done: true };
    }

    processed += 1;
    if (outcome.skipped) {
      migration.status = "paused";
      migration.lastError = "An asset has no usable source URL; migration paused.";
      await migration.save();
      return { moved, done: false, paused: true, migrationId: String(migration._id) };
    }
    moved += 1;
    migration.movedCount += 1;
    await migration.save();
  }

  return { moved, done: false, migrationId: String(migration._id) };
}
