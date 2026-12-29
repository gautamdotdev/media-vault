import { StorageAccount } from "../models/StorageAccount.js";
import { StorageSettings } from "../models/StorageSettings.js";
import { UploadJob } from "../models/UploadJob.js";
import { Vault } from "../models/Vault.js";
import { AppError, storageFull } from "../utils/errors.js";

const RESERVED_CACHE_MS = 15 * 1000;
let reservedCache = { at: 0, byAccount: new Map() };

async function reservedByAccount() {
  if (Date.now() - reservedCache.at < RESERVED_CACHE_MS) return reservedCache.byAccount;
  const rows = await UploadJob.aggregate([
    { $match: { status: { $in: ["created", "uploading", "retrying", "stalled", "uploaded", "finalizing"] } } },
    {
      $group: {
        _id: "$storageAccountKey",
        reserved: { $sum: { $max: [0, { $subtract: ["$fileSize", "$bytesUploaded"] }] } },
      },
    },
  ]);
  const map = new Map(rows.map((row) => [row._id, row.reserved || 0]));
  reservedCache = { at: Date.now(), byAccount: map };
  return map;
}

export function invalidateReservedCache() {
  reservedCache = { at: 0, byAccount: new Map() };
}

export async function getStorageSettingsDoc() {
  return (
    (await StorageSettings.findById("global")) ||
    (await StorageSettings.create({ _id: "global" }))
  );
}

function usedBytes(account) {
  return Math.max(
    Number(account.trackedBytes || 0) + Number(account.archivedBytes || 0),
    Number(account.usageSnapshot?.storageBytes || 0),
  );
}

function hasRoom(account, fileSize, reserved, thresholdPct) {
  if (account.maxFileBytes && fileSize > account.maxFileBytes) return false;
  if (!account.capacityBytes) return true;
  const used = usedBytes(account) + (reserved || 0);
  if (used >= account.capacityBytes) return false;
  const pct = (used / account.capacityBytes) * 100;
  return pct < thresholdPct;
}

/**
 * Pick the Cloudinary account for a new upload and persist the sticky choice.
 */
export async function pickAccountForUpload({ vaultId, fileSize = 0, settings: configuredSettings = null }) {
  const settings = configuredSettings || (await getStorageSettingsDoc());
  const thresholdPct = Number(settings.fillThresholdPct || 90);
  const accounts = await StorageAccount.find({ status: "active" }).sort({ priority: 1 });
  if (!accounts.length) throw storageFull();

  const reserved = await reservedByAccount();
  const vault = vaultId ? await Vault.findOne({ vaultId }) : null;

  if (settings.primaryStorageAccountKey) {
    const primary = accounts.find((account) => account.key === settings.primaryStorageAccountKey);
    if (!primary) {
      throw new AppError("The configured primary storage account is not active.", 503, "PRIMARY_STORAGE_UNAVAILABLE");
    }
    if (!hasRoom(primary, fileSize, reserved.get(primary.key), thresholdPct)) throw storageFull();
    if (vault && vault.storageAccountKey !== primary.key) {
      await Vault.updateOne({ vaultId }, { $set: { storageAccountKey: primary.key } });
    }
    return primary.key;
  }

  // 1. Admin pin
  if (vault?.storagePin) {
    const pinned = accounts.find((account) => account.key === vault.storagePin);
    if (pinned && hasRoom(pinned, fileSize, reserved.get(pinned.key), thresholdPct)) {
      return pinned.key;
    }
  }

  // 2. Sticky vault assignment
  if (vault?.storageAccountKey) {
    const sticky = accounts.find((account) => account.key === vault.storageAccountKey);
    if (sticky && hasRoom(sticky, fileSize, reserved.get(sticky.key), thresholdPct)) {
      return sticky.key;
    }
  }

  const eligible = accounts.filter((account) =>
    hasRoom(account, fileSize, reserved.get(account.key), thresholdPct),
  );
  if (!eligible.length) throw storageFull();

  let chosen;
  if (settings.strategy === "least-used") {
    chosen = eligible
      .map((account) => ({
        account,
        ratio: account.capacityBytes ? usedBytes(account) / account.capacityBytes : 0,
      }))
      .sort((a, b) => a.ratio - b.ratio)[0].account;
  } else if (settings.strategy === "round-robin") {
    const cursor = Number(settings.roundRobinCursor || 0) % eligible.length;
    chosen = eligible[cursor];
    settings.roundRobinCursor = (cursor + 1) % Math.max(1, eligible.length);
    await settings.save();
  } else {
    // fill-first: lowest priority (then lowest usage ratio)
    chosen = eligible
      .slice()
      .sort((a, b) => {
        if (a.priority !== b.priority) return a.priority - b.priority;
        const aRatio = a.capacityBytes ? usedBytes(a) / a.capacityBytes : 0;
        const bRatio = b.capacityBytes ? usedBytes(b) / b.capacityBytes : 0;
        return aRatio - bRatio;
      })[0];
  }

  if (vault && vault.storageAccountKey !== chosen.key) {
    await Vault.updateOne({ vaultId }, { $set: { storageAccountKey: chosen.key } });
  }

  return chosen.key;
}

/** Accounts that can receive migrated assets. */
export async function pickAccountForMigration({ excludeKey, fileSize = 0 }) {
  const settings = await getStorageSettingsDoc();
  const accounts = await StorageAccount.find({ status: "active", key: { $ne: excludeKey } });
  const reserved = await reservedByAccount();
  const eligible = accounts.filter((account) =>
    hasRoom(account, fileSize, reserved.get(account.key), Number(settings.fillThresholdPct || 90)),
  );
  if (!eligible.length) return null;
  return eligible.sort((a, b) => {
    const aRatio = a.capacityBytes ? usedBytes(a) / a.capacityBytes : 0;
    const bRatio = b.capacityBytes ? usedBytes(b) / b.capacityBytes : 0;
    return aRatio - bRatio;
  })[0].key;
}

export { usedBytes };
