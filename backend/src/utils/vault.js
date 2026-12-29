import { Vault } from "../models/Vault.js";
import { env } from "../config/config.js";

export const makeVaultId = () => {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const seg = () =>
    Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
  return `VAULT-${seg()}-${seg()}`;
};

export const makeShareCode = () => {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from({ length: 12 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
};

/**
 * Soft-destroyed vaults behave exactly like "not found" for the client, while
 * admin tooling can still load them without this filter.
 */
export async function findActiveVault(vaultId, projection = null) {
  const query = Vault.findOne({ vaultId, destroyedAt: null });
  if (projection) query.select(projection);
  return query;
}

export async function activeVaultExists(vaultId) {
  return Vault.exists({ vaultId, destroyedAt: null });
}

/**
 * Client-facing media projection. Storage provider/account details are never
 * included so regular users cannot see where objects are stored.
 */
export function mediaToClient(m) {
  return {
    id: m._id ? m._id.toString() : String(m.id),
    type: m.type,
    name: m.name,
    size: m.size,
    date: m.date,
    starred: m.starred,
    url: m.url,
    duration: m.duration,
    sizeBytes: m.sizeBytes ?? null,
    format: m.format ?? null,
    resourceType: m.resourceType ?? m.type,
    width: m.width ?? null,
    height: m.height ?? null,
    folderId: m.folderId ?? null,
    ...(m.trashedAt
      ? {
          trashedAt: m.trashedAt,
          trashExpiresAt: m.trashExpiresAt ?? null,
          trashPreviousFolderId: m.trashPreviousFolderId ?? null,
        }
      : {}),
  };
}

export const normalizeFolder = (folder) => ({
  folderId: folder.folderId,
  name: folder.name,
  parentFolderId: folder.parentFolderId || null,
  createdAt: folder.createdAt || null,
  updatedAt: folder.updatedAt || null,
});

export const normalizeVault = (vaultDoc) => {
  const vault = vaultDoc.toObject();
  const activeMedia = (vault.media || []).filter((m) => !m.trashedAt);
  const trashedMedia = (vault.media || []).filter((m) => m.trashedAt);
  return {
    id: vault.vaultId,
    name: vault.name,
    description: vault.description,
    themeColor: vault.themeColor,
    shareCode: vault.shareCode,
    shareEnabled: vault.shareEnabled,
    shareConfig: vault.shareConfig || { type: "full", sharedIds: [] },
    status: vault.status || "active",
    isAdmin: Boolean(vault.isAdmin || env.adminVaultIds.includes(vault.vaultId)),
    pendingExpiresAt: vault.pendingExpiresAt,
    recoveryEmail: vault.recoveryEmail || null,
    scheduledDestroyAt: vault.scheduledDestroyAt || null,
    security: {
      biometricRequired: Boolean(vault.security?.biometricRequired),
      hasRecoveryCodes: (vault.security?.recoveryCodeHashes?.length || 0) > 0,
    },
    folders: (vault.folders || []).map(normalizeFolder),
    media: activeMedia.map((m) => mediaToClient(m)),
    trashCount: trashedMedia.length,
  };
};

export const normalizeSharedVault = (vaultDoc) => {
  const vault = vaultDoc.toObject();
  const config = vault.shareConfig || { type: "full", sharedIds: [] };
  let media = (vault.media || []).filter((m) => !m.trashedAt);
  if (config.type === "selected") {
    media = media.filter((m) => config.sharedIds.includes(m._id.toString()));
  }

  return {
    name: vault.name,
    description: vault.description,
    themeColor: vault.themeColor,
    media: media.map((m) => {
      const item = mediaToClient(m);
      // Shared links never expose storage internals.
      delete item.sizeBytes;
      return item;
    }),
  };
};

export const toVaultMap = (vaults) =>
  vaults.reduce((acc, item) => {
    acc[item.id] = item;
    return acc;
  }, {});
