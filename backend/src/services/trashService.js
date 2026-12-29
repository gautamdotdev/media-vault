import { env } from "../config/config.js";
import { Vault } from "../models/Vault.js";
import { archiveMedia } from "./archiveService.js";
import { recordActivity } from "../utils/activityLog.js";
import { AppError } from "../utils/errors.js";
import { mediaToClient } from "../utils/vault.js";

export function trashRetentionMs() {
  return env.trashRetentionDays * 24 * 60 * 60 * 1000;
}

/**
 * Move vault media into the user's Trash. Trashed items remain in the vault
 * document (so they can be restored) but are hidden from the normal vault,
 * shared links, and search results.
 */
export async function trashMedia({ vault, ids, via = "user_delete", req = null }) {
  const idSet = new Set((ids || []).map((id) => id.toString()));
  if (!idSet.size) return { trashed: 0, media: [] };
  const now = new Date();
  const expiresAt = new Date(now.getTime() + trashRetentionMs());
  const trashed = [];

  for (const media of vault.media) {
    if (!idSet.has(media._id.toString()) || media.trashedAt) continue;
    media.trashedAt = now;
    media.trashExpiresAt = expiresAt;
    media.trashPreviousFolderId = media.folderId || null;
    media.folderId = null;
    media.starred = false;
    trashed.push(media);
  }
  if (!trashed.length) return { trashed: 0, media: [] };

  if (vault.shareConfig?.type === "selected" && Array.isArray(vault.shareConfig.sharedIds)) {
    vault.shareConfig.sharedIds = vault.shareConfig.sharedIds.filter((id) => !idSet.has(String(id)));
  }
  await vault.save();

  if (req) {
    await recordActivity(req, {
      vaultId: vault.vaultId,
      action: "media_trashed",
      category: "media",
      severity: "warning",
      status: "success",
      summary: `${trashed.length} item${trashed.length === 1 ? "" : "s"} moved to Trash`,
      details: {
        count: trashed.length,
        via,
        expiresAt: expiresAt.toISOString(),
        items: trashed.slice(0, 10).map((media) => media.name),
      },
    });
  }
  return { trashed: trashed.length, media: trashed.map(mediaToClient) };
}

export async function restoreTrash({ vault, ids, req = null }) {
  const idSet = new Set((ids || []).map((id) => id.toString()));
  const folderIds = new Set((vault.folders || []).map((folder) => folder.folderId));
  let restored = 0;
  for (const media of vault.media) {
    if (!idSet.has(media._id.toString()) || !media.trashedAt) continue;
    media.trashedAt = null;
    media.trashExpiresAt = null;
    media.folderId =
      media.trashPreviousFolderId && folderIds.has(media.trashPreviousFolderId)
        ? media.trashPreviousFolderId
        : null;
    media.trashPreviousFolderId = null;
    restored += 1;
  }
  if (restored) {
    await vault.save();
    if (req) {
      await recordActivity(req, {
        vaultId: vault.vaultId,
        action: "media_restored",
        category: "media",
        severity: "info",
        status: "success",
        summary: `${restored} item${restored === 1 ? "" : "s"} restored from Trash`,
        details: { count: restored },
      });
    }
  }
  return restored;
}

/**
 * Permanently remove trashed media from the user's vault and provider storage,
 * while retaining metadata for the administrator's deleted-media view.
 * Used by Delete now and by the 30-day trash expiration sweeper.
 */
export async function permanentlyDeleteMedia({
  vault,
  mediaItems,
  via = "delete_now",
  req = null,
}) {
  if (!mediaItems?.length) return { deleted: 0 };
  await archiveMedia({
    vault,
    mediaItems,
    via,
    req,
    keepInPlace: true,
    deleteFromStorage: true,
  });
  return { deleted: mediaItems.length };
}

export async function listTrash(vault) {
  const items = (vault.media || [])
    .filter((media) => media.trashedAt)
    .sort((a, b) => new Date(b.trashedAt).getTime() - new Date(a.trashedAt).getTime())
    .map(mediaToClient);
  return items;
}

export async function getTrashItemOrThrow(vault, id) {
  const item = vault.media.id(id);
  if (!item || !item.trashedAt) {
    throw new AppError("Trash item not found", 404, "TRASH_NOT_FOUND");
  }
  return item;
}

/**
 * Remove trash items whose 30-day retention expired. Returns the count of
 * permanently deleted items across all vaults.
 */
export async function purgeExpiredTrash({ limitVaults = 20 } = {}) {
  const now = new Date();
  const vaults = await Vault.find({
    destroyedAt: null,
    "media.trashExpiresAt": { $lte: now },
  }).limit(limitVaults);

  let deleted = 0;
  for (const vault of vaults) {
    const expired = vault.media.filter(
      (media) => media.trashedAt && media.trashExpiresAt && new Date(media.trashExpiresAt) <= now,
    );
    if (!expired.length) continue;
    await archiveMedia({
      vault,
      mediaItems: expired,
      via: "trash_expired",
      keepInPlace: true,
      deleteFromStorage: true,
    });
    deleted += expired.length;
  }
  return deleted;
}
