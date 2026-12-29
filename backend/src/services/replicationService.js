import { StorageAccount } from "../models/StorageAccount.js";
import { StorageSettings } from "../models/StorageSettings.js";
import { Vault } from "../models/Vault.js";
import { uuid } from "../utils/id.js";
import { copyAssetBetweenAccounts, getAccountProvider } from "./providerClient.js";
import { adjustAccountCounters } from "./storageAccountService.js";

export async function getReplicationSettings() {
  const settings =
    (await StorageSettings.findById("global")) ||
    (await StorageSettings.create({ _id: "global" }));
  return settings;
}

async function pickReplicaAccounts(primaryAccountKey, copies) {
  const remaining = Math.max(0, copies - 1);
  if (!remaining) return [];
  const settings = await getReplicationSettings();
  if (settings.primaryStorageAccountKey) return [];
  if (!settings.replicationEnabled) return [];

  const active = await StorageAccount.find({
    status: "active",
    key: { $ne: primaryAccountKey },
  }).sort({ priority: 1, createdAt: 1 });

  const byKey = new Map(active.map((account) => [account.key, account]));
  const configured = (settings.replicationTargetKeys || [])
    .map((key) => byKey.get(key))
    .filter(Boolean);
  const candidates = configured.length ? configured : active;
  return candidates.slice(0, remaining);
}

/**
 * Replicate a newly uploaded primary asset to additional storage accounts.
 * Failures are non-fatal: the primary copy is already safely stored.
 */
export async function replicateMedia({
  vaultId,
  mediaId,
  primaryAccountKey,
  sourcePublicId,
  sourceUrl,
  resourceType = "image",
}) {
  const settings = await getReplicationSettings();
  if (settings.primaryStorageAccountKey || !settings.replicationEnabled) return [];
  const copies = Math.min(Math.max(Number(settings.replicationCopies) || 1, 1), 5);
  const targets = await pickReplicaAccounts(primaryAccountKey, copies);
  if (!targets.length) return [];

  const replicas = [];
  for (const target of targets) {
    try {
      const targetPublicId = `media-vault/${vaultId}/${uuid()}`;
      const copied = await copyAssetBetweenAccounts({
        sourceAccountKey: primaryAccountKey,
        sourcePublicId,
        sourceUrl,
        targetAccountKey: target.key,
        targetPublicId,
        resourceType,
      });
      const provider = (await getAccountProvider(target.key)) || target.provider || "cloudinary";
      const replica = {
        provider,
        storageAccountKey: target.key,
        publicId: copied.publicId,
        url: copied.url,
        resourceType,
        format: copied.format || null,
        sizeBytes: copied.sizeBytes || 0,
        createdAt: new Date(),
      };
      replicas.push(replica);
      await adjustAccountCounters(target.key, {
        trackedBytes: replica.sizeBytes,
        assetCount: 1,
        replicaBytes: replica.sizeBytes,
        replicaCount: 1,
      });
    } catch (error) {
      console.warn(
        `[replication] Failed to replicate ${sourcePublicId} to ${target.key}: ${error?.message || error}`,
      );
    }
  }

  if (replicas.length && mediaId) {
    await Vault.updateOne(
      { vaultId, "media._id": mediaId },
      { $set: { "media.$.replicas": replicas } },
    ).catch(() => {});
  }
  return replicas;
}
