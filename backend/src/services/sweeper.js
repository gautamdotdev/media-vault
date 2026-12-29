import crypto from "crypto";
import { SweeperLock } from "../models/SweeperLock.js";
import { UploadJob } from "../models/UploadJob.js";
import { Vault } from "../models/Vault.js";
import { finalizeJob } from "./uploadJobService.js";
import { processArchiveMoves } from "./archiveService.js";
import { purgeExpiredTrash } from "./trashService.js";
import { destroyVaultInternal } from "./vaultDestructionService.js";
import { runNextMigrationBatch } from "./storageMigrationService.js";

const LAZY_LEASE = "lazy-sweep";
const LAZY_INTERVAL_MS = 60 * 1000;
const LEASE_TTL_MS = 90 * 1000;
const STALL_MS = 90 * 1000;

async function acquireLease(name, ttlMs = LEASE_TTL_MS) {
  const now = new Date();
  try {
    return await SweeperLock.findOneAndUpdate(
      {
        _id: name,
        $or: [{ lockedUntil: { $lt: now } }, { lockedUntil: { $exists: false } }],
      },
      {
        $set: {
          owner: crypto.randomUUID(),
          lockedUntil: new Date(Date.now() + ttlMs),
          lastRunAt: now,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
  } catch (error) {
    if (error?.code === 11000) return null;
    throw error;
  }
}

async function releaseLease(name) {
  await SweeperLock.updateOne({ _id: name }, { $set: { lockedUntil: new Date(0) } }).catch(() => {});
}

/**
 * Cheap, lease-protected sweep. Called opportunistically from upload endpoints
 * so correctness never depends on a cron job.
 */
export async function maybeSweep() {
  const lease = await acquireLease(LAZY_LEASE, LAZY_INTERVAL_MS + 5000).catch(() => null);
  if (!lease) return null;
  try {
    return await sweep({ budgetMs: 4000, finalizeLimit: 5 });
  } finally {
    await releaseLease(LAZY_LEASE);
  }
}

export async function sweep({ budgetMs = 10000, finalizeLimit = 10 } = {}) {
  const startedAt = Date.now();
  const summary = {
    stalled: 0,
    finalized: 0,
    finalizeFailed: 0,
    expired: 0,
    archiveMoves: 0,
    migrations: 0,
    trashPurged: 0,
    vaultsDestroyed: 0,
  };

  const stallCutoff = new Date(Date.now() - STALL_MS);
  const stallResult = await UploadJob.updateMany(
    { status: "uploading", heartbeatAt: { $lt: stallCutoff } },
    { $set: { status: "stalled" } },
  );
  summary.stalled = stallResult.modifiedCount || 0;

  const candidates = await UploadJob.find({
    status: { $in: ["uploaded", "finalizing", "stalled", "retrying"] },
  })
    .sort({ updatedAt: 1 })
    .limit(Math.min(finalizeLimit, 25));

  for (const job of candidates) {
    if (Date.now() - startedAt > budgetMs) break;
    try {
      await finalizeJob(job);
      summary.finalized += 1;
    } catch {
      summary.finalizeFailed += 1;
    }
  }

  const expireResult = await UploadJob.updateMany(
    {
      status: { $in: ["created", "uploading", "retrying", "stalled", "uploaded", "finalizing"] },
      expiresAt: { $lt: new Date() },
    },
    { $set: { status: "expired" } },
  );
  summary.expired = expireResult.modifiedCount || 0;

  if (Date.now() - startedAt < budgetMs) {
    const moves = await processArchiveMoves({ limit: 10, budgetMs: Math.min(3000, budgetMs) });
    summary.archiveMoves = moves.moved;
  }

  if (Date.now() - startedAt < budgetMs) {
    const migrations = await runNextMigrationBatch({ budgetMs: Math.min(3000, budgetMs) });
    summary.migrations = migrations.moved;
  }

  if (Date.now() - startedAt < budgetMs) {
    try {
      summary.trashPurged = await purgeExpiredTrash({ limitVaults: 10 });
    } catch (error) {
      console.error(`[sweeper] Trash purge failed: ${error?.message || error}`);
    }
  }

  if (Date.now() - startedAt < budgetMs) {
    const dueVaults = await Vault.find({
      destroyedAt: null,
      scheduledDestroyAt: { $ne: null, $lte: new Date() },
    }).limit(5);
    for (const vault of dueVaults) {
      if (Date.now() - startedAt > budgetMs) break;
      try {
        await destroyVaultInternal({
          vault,
          via: "scheduled_destroy",
          reason: "scheduled_destroy",
        });
        summary.vaultsDestroyed += 1;
      } catch (error) {
        console.error(`[sweeper] Scheduled destruction failed for ${vault.vaultId}: ${error?.message || error}`);
      }
    }
  }

  return summary;
}

let intervalHandle = null;

export function startInternalSweeper({ intervalMs = 60 * 1000 } = {}) {
  if (intervalHandle) return intervalHandle;
  intervalHandle = setInterval(() => {
    void maybeSweep().catch(() => {});
  }, intervalMs);
  if (typeof intervalHandle.unref === "function") intervalHandle.unref();
  return intervalHandle;
}

export function stopInternalSweeper() {
  if (intervalHandle) clearInterval(intervalHandle);
  intervalHandle = null;
}
