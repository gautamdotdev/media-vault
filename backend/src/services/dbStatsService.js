import mongoose from "mongoose";
import { env } from "../config/config.js";
import { AdminSession } from "../models/AdminSession.js";
import { AdminAuditLog } from "../models/AdminAuditLog.js";
import { ArchivedMedia } from "../models/ArchivedMedia.js";
import { ArchiveRequest } from "../models/ArchiveRequest.js";
import { UploadJob } from "../models/UploadJob.js";
import { Vault } from "../models/Vault.js";
import { StorageAccount } from "../models/StorageAccount.js";
import { WebAuthnChallenge } from "../models/WebAuthnChallenge.js";
import { ActivityLog } from "../models/ActivityLog.js";
import { listAccounts } from "./storageAccountService.js";

function safeNumber(value) {
  return Number.isFinite(Number(value)) ? Number(value) : 0;
}

export async function getDatabaseStats() {
  const connected = mongoose.connection.readyState === 1;
  const db = mongoose.connection.db;
  let dbStats = null;
  let dbError = null;

  if (connected && db) {
    try {
      dbStats = await db.command({ dbStats: 1, scale: 1 });
    } catch (error) {
      dbError = String(error.message || "dbStats unavailable").slice(0, 300);
    }
  }

  const [
    vaults,
    activeVaults,
    archivedVaults,
    uploadJobs,
    completedJobs,
    failedJobs,
    archivedMedia,
    archivedBytes,
    archiveRequests,
    pendingRequests,
    adminSessions,
    auditEntries,
    activityLogs,
    challenges,
    storageAccounts,
  ] = await Promise.all([
    Vault.countDocuments({}),
    Vault.countDocuments({ destroyedAt: null }),
    Vault.countDocuments({ destroyedAt: { $ne: null } }),
    UploadJob.countDocuments({}),
    UploadJob.countDocuments({ status: "completed" }),
    UploadJob.countDocuments({ status: "failed" }),
    ArchivedMedia.countDocuments({ status: "archived" }),
    ArchivedMedia.aggregate([
      { $match: { status: "archived" } },
      { $group: { _id: null, bytes: { $sum: "$sizeBytes" } } },
    ]),
    ArchiveRequest.countDocuments({}),
    ArchiveRequest.countDocuments({ status: "pending" }),
    AdminSession.countDocuments({ revokedAt: null, absoluteExpiresAt: { $gt: new Date() } }),
    AdminAuditLog.countDocuments({}),
    ActivityLog.countDocuments({}),
    WebAuthnChallenge.countDocuments({}),
    StorageAccount.countDocuments({}),
  ]);

  const accounts = await listAccounts();
  const liveBytes = accounts.reduce((sum, account) => sum + safeNumber(account.trackedBytes), 0);
  const totalBytes = accounts.reduce((sum, account) => sum + safeNumber(account.usedBytes), 0);
  const capacityBytes = accounts.reduce(
    (sum, account) => sum + safeNumber(account.capacityBytes),
    0,
  );

  const storageSize = safeNumber(dbStats?.storageSize);
  const indexSize = safeNumber(dbStats?.indexSize);
  const dataSize = safeNumber(dbStats?.dataSize);
  const limit = env.mongoStorageLimitBytes;

  return {
    database: {
      connected,
      name: db?.databaseName || null,
      collections: safeNumber(dbStats?.collections),
      objects: safeNumber(dbStats?.objects),
      dataSize,
      storageSize,
      indexSize,
      totalSize: storageSize + indexSize,
      limitBytes: limit || null,
      usagePct: limit ? Math.min(100, Math.round(((storageSize + indexSize) / limit) * 100)) : null,
      error: dbError,
    },
    counts: {
      vaults,
      activeVaults,
      archivedVaults,
      uploadJobs,
      completedJobs,
      failedJobs,
      archivedMedia,
      archiveRequests,
      pendingRequests,
      adminSessions,
      auditEntries,
      activityLogs,
      challenges,
      storageAccounts,
    },
    storage: {
      liveBytes,
      totalBytes,
      capacityBytes,
      archivedBytes: archivedBytes[0]?.bytes || 0,
      accounts: accounts.length,
    },
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Removes only ephemeral/admin-session rows. Media, vaults, archive records and
 * audit logs are never deleted by this routine.
 */
export async function cleanupEphemeralData() {
  const now = new Date();
  const [sessions, challenges, jobs] = await Promise.all([
    AdminSession.deleteMany({
      $or: [{ revokedAt: { $ne: null } }, { absoluteExpiresAt: { $lte: now } }],
    }),
    WebAuthnChallenge.deleteMany({ expiresAt: { $lte: now } }),
    UploadJob.deleteMany({
      status: { $in: ["completed", "cancelled", "expired"] },
      updatedAt: { $lte: new Date(now.getTime() - env.uploadJobTtlHours * 60 * 60 * 1000) },
    }),
  ]);
  return {
    adminSessions: sessions.deletedCount || 0,
    challenges: challenges.deletedCount || 0,
    uploadJobs: jobs.deletedCount || 0,
  };
}
