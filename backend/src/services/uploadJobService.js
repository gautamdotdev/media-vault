import { UploadJob } from "../models/UploadJob.js";
import { Vault } from "../models/Vault.js";
import { env } from "../config/config.js";
import { AppError, storageFull } from "../utils/errors.js";
import { formatBytes, parseSizeToBytes, uuid } from "../utils/id.js";
import { mediaToClient } from "../utils/vault.js";
import { recordActivity } from "../utils/activityLog.js";
import { renameUploadPath } from "./cloudinaryClient.js";
import {
  buildProviderUploadSignature,
  getAccountProvider,
  resolveProviderAsset,
} from "./providerClient.js";
import { replicateMedia } from "./replicationService.js";
import { adjustAccountCounters } from "./storageAccountService.js";
import {
  getStorageSettingsDoc,
  invalidateReservedCache,
  pickAccountForMigration,
  pickAccountForUpload,
} from "./storageRouter.js";

export const MAX_FILE_SIZE = 5 * 1024 * 1024 * 1024;
export const CHUNK_SIZE = 6 * 1024 * 1024;
export const SINGLE_UPLOAD_THRESHOLD = 20 * 1024 * 1024;
export const MAX_CHUNKS = Math.ceil(MAX_FILE_SIZE / CHUNK_SIZE);
export const VAULT_FOLDER_PREFIX = "media-vault";

const SIGNATURE_TTL_MS = 60 * 60 * 1000;
const COMPLETED_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function folderForVault(vaultId) {
  return `${VAULT_FOLDER_PREFIX}/${vaultId}`;
}

export function assertVaultId(vaultId) {
  if (typeof vaultId !== "string" || !/^[A-Za-z0-9_-]{4,64}$/.test(vaultId)) {
    throw new AppError("A valid vaultId is required", 400, "VALIDATION_ERROR");
  }
  return vaultId;
}

export function assertOwnedPublicId(publicId, vaultId) {
  const prefix = `${folderForVault(vaultId)}/`;
  if (typeof publicId !== "string" || !publicId.startsWith(prefix)) {
    throw new AppError("publicId does not belong to this vault", 400, "VALIDATION_ERROR");
  }
  if (publicId.length > 300 || publicId.includes("..")) {
    throw new AppError("Invalid publicId", 400, "VALIDATION_ERROR");
  }
  return publicId;
}

export function getMaxUploadFileBytes(settings = null) {
  return settings?.uploadMaxFileBytesOverride ?? env.maxUploadFileBytes;
}

export function parseFileSize(fileSize, maxFileSize = env.maxUploadFileBytes) {
  const size = Number(fileSize);
  if (!Number.isFinite(size) || size <= 0) {
    throw new AppError("fileSize must be a positive number", 400, "VALIDATION_ERROR");
  }
  if (size > maxFileSize) {
    throw new AppError(
      `File exceeds the maximum allowed size of ${Math.floor(maxFileSize / (1024 * 1024))}MB`,
      413,
      "FILE_TOO_LARGE",
    );
  }
  return Math.ceil(size);
}

export function normalizeResourceType(resourceType) {
  return resourceType === "video" || resourceType === "image" ? resourceType : "auto";
}

async function buildSignature(job, accountKey = job.storageAccountKey) {
  return buildProviderUploadSignature(accountKey, job);
}

export function serializeJob(job, { includeSignature = null } = {}) {
  const source = typeof job.toObject === "function" ? job.toObject() : job;
  return {
    jobId: source.jobId,
    clientId: source.clientId,
    vaultId: source.vaultId,
    batchId: source.batchId,
    fileName: source.fileName,
    fileSize: source.fileSize,
    mimeType: source.mimeType,
    resourceType: source.resourceType,
    fingerprint: source.fingerprint,
    folderId: source.folderId || null,
    storageAccountKey: source.storageAccountKey,
    publicId: source.publicId,
    uploadId: source.uploadId,
    chunked: source.chunked,
    chunkSize: source.chunkSize,
    totalChunks: source.totalChunks,
    uploadedChunks: source.uploadedChunks || [],
    bytesUploaded: source.bytesUploaded || 0,
    status: source.status,
    attempts: source.attempts || 0,
    autoRetryRound: source.autoRetryRound || 0,
    lastError: source.lastError || null,
    deviceId: source.deviceId,
    deviceName: source.deviceName,
    heartbeatAt: source.heartbeatAt,
    mediaId: source.mediaId,
    completedAt: source.completedAt,
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
    signature: includeSignature,
  };
}

export async function createJobs({
  vaultId,
  batchId,
  deviceId,
  deviceName,
  folderId = null,
  files,
  configuredStorageSettings = null,
}) {
  assertVaultId(vaultId);
  if (!Array.isArray(files) || !files.length) {
    throw new AppError("files array is required", 400, "VALIDATION_ERROR");
  }
  if (files.length > 50) {
    throw new AppError("At most 50 files can be created per request", 400, "BATCH_TOO_LARGE");
  }

  const vault = await Vault.findOne({ vaultId, destroyedAt: null }).select("folders");
  if (!vault) throw new AppError("Vault not found", 404, "VAULT_NOT_FOUND");
  const folderIds = new Set((vault.folders || []).map((folder) => folder.folderId));
  const storageSettings = configuredStorageSettings || (await getStorageSettingsDoc());
  const maxFileSize = getMaxUploadFileBytes(storageSettings);
  const normalizedFiles = files.map((file) => {
    const clientId = String(file.clientId || "").slice(0, 100);
    if (!clientId) {
      throw new AppError("clientId is required for every file", 400, "VALIDATION_ERROR");
    }
    const uploadFolderId = file.folderId ?? folderId ?? null;
    if (uploadFolderId && !folderIds.has(uploadFolderId)) {
      throw new AppError("Folder not found", 404, "FOLDER_NOT_FOUND");
    }
    return {
      file,
      clientId,
      uploadFolderId,
      fileSize: parseFileSize(file.fileSize, maxFileSize),
      resourceType: normalizeResourceType(file.resourceType),
    };
  });
  const clientIds = [...new Set(normalizedFiles.map((item) => item.clientId))];
  const existingJobs = await UploadJob.find({ vaultId, clientId: { $in: clientIds } });
  const jobsByClientId = new Map(existingJobs.map((job) => [job.clientId, job]));
  const jobsToCreate = [
    ...new Map(
      normalizedFiles
        .filter((item) => !jobsByClientId.has(item.clientId))
        .map((item) => [item.clientId, item]),
    ).values(),
  ];
  let primaryAccountKey = null;
  if (storageSettings?.primaryStorageAccountKey) {
    primaryAccountKey = await pickAccountForUpload({
      vaultId,
      fileSize: jobsToCreate.reduce((sum, item) => sum + item.fileSize, 0),
      settings: storageSettings,
    });
  }
  const providersByAccount = new Map();
  const signaturesByClientId = new Map();

  if (primaryAccountKey && jobsToCreate.length) {
    const provider = await getAccountProvider(primaryAccountKey);
    providersByAccount.set(primaryAccountKey, provider);
    const jobInputs = jobsToCreate.map(({ file, clientId, uploadFolderId, fileSize, resourceType }) => {
      const chunked = provider === "cloudinary" && fileSize > SINGLE_UPLOAD_THRESHOLD;
      return {
        jobId: uuid(),
        clientId,
        vaultId,
        batchId: batchId || null,
        fileName: String(file.fileName || "upload").slice(0, 500),
        fileSize,
        mimeType: String(file.mimeType || "").slice(0, 200) || null,
        resourceType,
        fingerprint: String(file.fingerprint || `${file.fileName}|${fileSize}|${file.lastModified || 0}`).slice(0, 300),
        folderId: uploadFolderId,
        storageAccountKey: primaryAccountKey,
        publicId: `${folderForVault(vaultId)}/${uuid()}`,
        uploadId: uuid(),
        chunked,
        chunkSize: CHUNK_SIZE,
        totalChunks: chunked ? Math.max(1, Math.ceil(fileSize / CHUNK_SIZE)) : 1,
        uploadedChunks: [],
        bytesUploaded: 0,
        status: "created",
        deviceId: deviceId || null,
        deviceName: deviceName || null,
        heartbeatAt: new Date(),
        expiresAt: new Date(Date.now() + env.uploadJobTtlHours * 60 * 60 * 1000),
      };
    });
    try {
      await UploadJob.insertMany(jobInputs, { ordered: false });
    } catch (error) {
      const writeErrors = error?.writeErrors || [];
      const duplicateOnly =
        error?.code === 11000 ||
        (writeErrors.length > 0 &&
          writeErrors.every((entry) => entry?.code === 11000 || entry?.err?.code === 11000));
      if (!duplicateOnly) throw error;
    }
    const persistedJobs = await UploadJob.find({
      vaultId,
      clientId: { $in: jobsToCreate.map((item) => item.clientId) },
    });
    for (const job of persistedJobs) jobsByClientId.set(job.clientId, job);
    invalidateReservedCache();
  }

  for (const item of normalizedFiles) {
    if (signaturesByClientId.has(item.clientId)) continue;
    let job = jobsByClientId.get(item.clientId);
    if (!job) {
      const { file, clientId, uploadFolderId, fileSize, resourceType } = item;
      const storageAccountKey =
        primaryAccountKey ||
        (await pickAccountForUpload({ vaultId, fileSize, settings: storageSettings }));
      let provider = providersByAccount.get(storageAccountKey);
      if (!provider) {
        provider = await getAccountProvider(storageAccountKey);
        providersByAccount.set(storageAccountKey, provider);
      }
      const publicId = `${folderForVault(vaultId)}/${uuid()}`;
      const chunked = provider === "cloudinary" && fileSize > SINGLE_UPLOAD_THRESHOLD;
      const totalChunks = chunked ? Math.max(1, Math.ceil(fileSize / CHUNK_SIZE)) : 1;
      const jobId = uuid();
      try {
        job = await UploadJob.create({
          jobId,
          clientId,
          vaultId,
          batchId: batchId || null,
          fileName: String(file.fileName || "upload").slice(0, 500),
          fileSize,
          mimeType: String(file.mimeType || "").slice(0, 200) || null,
          resourceType,
          fingerprint: String(file.fingerprint || `${file.fileName}|${fileSize}|${file.lastModified || 0}`).slice(0, 300),
          folderId: uploadFolderId,
          storageAccountKey,
          publicId,
          uploadId: uuid(),
          chunked,
          chunkSize: CHUNK_SIZE,
          totalChunks,
          uploadedChunks: [],
          bytesUploaded: 0,
          status: "created",
          deviceId: deviceId || null,
          deviceName: deviceName || null,
          heartbeatAt: new Date(),
          expiresAt: new Date(Date.now() + env.uploadJobTtlHours * 60 * 60 * 1000),
        });
      } catch (error) {
        if (error?.code === 11000) {
          job = await UploadJob.findOne({ vaultId, clientId });
        } else {
          throw error;
        }
      }
      jobsByClientId.set(clientId, job);
      invalidateReservedCache();
    }

    signaturesByClientId.set(
      item.clientId,
      serializeJob(job, { includeSignature: await buildSignature(job) }),
    );
  }

  return normalizedFiles.map((item) => signaturesByClientId.get(item.clientId));
}

export async function getJobForVault(jobId, vaultId) {
  const job = await UploadJob.findOne({ jobId, vaultId });
  if (!job) throw new AppError("Upload job not found", 404, "JOB_NOT_FOUND");
  return job;
}

export async function refreshJobSignature(jobId, vaultId) {
  const job = await getJobForVault(jobId, vaultId);
  if (["completed", "cancelled", "expired"].includes(job.status)) {
    throw new AppError(`Job is ${job.status}`, 409, "JOB_CLOSED");
  }
  return buildSignature(job);
}

export async function recordProgress(jobId, vaultId, { uploadedChunks = [], bytesUploaded }) {
  const job = await getJobForVault(jobId, vaultId);
  if (["completed", "cancelled", "expired"].includes(job.status)) {
    return serializeJob(job);
  }

  const nextBytes = Math.max(
    Number(job.bytesUploaded) || 0,
    Math.min(Number(bytesUploaded) || 0, job.fileSize),
  );
  const update = {
    $set: {
      heartbeatAt: new Date(),
      bytesUploaded: nextBytes,
      status: job.status === "created" ? "uploading" : job.status === "retrying" ? "uploading" : job.status,
    },
  };
  if (Array.isArray(uploadedChunks) && uploadedChunks.length) {
    update.$addToSet = { uploadedChunks: { $each: uploadedChunks.map(Number).filter(Number.isFinite) } };
  }

  const updated = await UploadJob.findOneAndUpdate({ jobId, vaultId }, update, { new: true });
  return serializeJob(updated);
}

async function resolveAsset(job) {
  const preferredType = job.resourceType === "auto" ? null : job.resourceType;
  const found = await resolveProviderAsset(job.storageAccountKey, job.publicId, preferredType);
  if (found) return found;

  const provider = await getAccountProvider(job.storageAccountKey);
  if (provider !== "cloudinary") return null;

  // Backwards compatibility: signatures used to include both `folder` and the
  // fully-qualified `public_id`, so Cloudinary stored the asset at
  // `folder + "/" + public_id`. Move it back to the canonical public id the job
  // (and every later request) expects.
  const legacyPublicId = `${folderForVault(job.vaultId)}/${job.publicId}`;
  if (legacyPublicId === job.publicId) return null;

  const legacy = await resolveProviderAsset(job.storageAccountKey, legacyPublicId, preferredType);
  if (!legacy) return null;

  try {
    await renameUploadPath(job.storageAccountKey, legacyPublicId, job.publicId, {
      resourceType: legacy.resourceType,
    });
    const repaired = await resolveProviderAsset(job.storageAccountKey, job.publicId, preferredType);
    if (repaired) return repaired;
  } catch {
    // Rename is best-effort (another worker may have moved it, or the target
    // now exists). The legacy result is still a valid asset, so use it.
  }
  return legacy;
}

export async function finalizeJob(job, req = null) {
  if (job.status === "completed" && job.mediaId) {
    const vault = await Vault.findOne({ vaultId: job.vaultId });
    const existing = vault?.media.id(job.mediaId);
    return {
      media: existing ? mediaToClient(existing) : null,
      mediaCount: vault?.media.length || 0,
      job: serializeJob(job),
      alreadyCompleted: true,
    };
  }

  job.status = "finalizing";
  await job.save();

  let found = null;
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      found = await resolveAsset(job);
      if (found) break;
    } catch (error) {
      lastError = error;
      if (!error.retryable) throw error;
      await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
    }
  }

  if (!found) {
    job.status = "uploaded";
    job.lastError = {
      code: lastError?.code || "ASSET_NOT_READY",
      message: lastError?.message || "Cloudinary has not finished processing this upload",
      retryable: true,
      at: new Date(),
    };
    await job.save();
    throw new AppError(
      "Cloudinary has not finished processing this upload. It will be finalized automatically.",
      409,
      "ASSET_NOT_READY",
    );
  }

  const { result, resourceType } = found;
  const bytes = Number(result.bytes) || job.fileSize;
  const mediaSubdoc = {
    type: resourceType === "video" || result.resource_type === "video" ? "video" : "image",
    name: job.fileName,
    size: formatBytes(bytes),
    sizeBytes: bytes,
    date: new Date().toISOString(),
    starred: false,
    url: result.secure_url || null,
    cloudinaryPublicId: result.public_id,
    storageAccountKey: job.storageAccountKey,
    folderId: job.folderId || null,
    replicas: [],
    resourceType,
    format: result.format || null,
    width: result.width || null,
    height: result.height || null,
    uploadJobId: job.jobId,
    ...(resourceType === "video" && result.duration
      ? { duration: `${Math.round(result.duration)}s` }
      : {}),
  };

  const updated = await Vault.findOneAndUpdate(
    {
      vaultId: job.vaultId,
      destroyedAt: null,
      "media.cloudinaryPublicId": { $ne: result.public_id },
    },
    { $push: { media: { $each: [mediaSubdoc], $position: 0 } } },
    { new: true },
  );

  let vault = updated;
  let inserted = Boolean(updated);
  if (!updated) {
    vault = await Vault.findOne({ vaultId: job.vaultId });
    inserted = false;
  }

  const media = vault?.media.find((item) => item.cloudinaryPublicId === result.public_id);

  if (inserted) {
    await adjustAccountCounters(job.storageAccountKey, {
      trackedBytes: bytes,
      assetCount: 1,
    });
    if (media?._id) {
      await replicateMedia({
        vaultId: job.vaultId,
        mediaId: media._id,
        primaryAccountKey: job.storageAccountKey,
        sourcePublicId: result.public_id,
        sourceUrl: result.secure_url || null,
        resourceType,
      }).catch(() => {});
    }
    if (req) {
      await recordActivity(req, {
        vaultId: job.vaultId,
        action: "media_uploaded",
        category: "media",
        severity: "info",
        status: "success",
        summary: `1 item uploaded`,
        details: { count: 1, items: [job.fileName], storageAccountKey: job.storageAccountKey },
      });
    }
  }

  job.status = "completed";
  job.mediaId = media?._id?.toString() || null;
  job.completedAt = new Date();
  job.bytesUploaded = bytes;
  job.expiresAt = new Date(Date.now() + COMPLETED_TTL_MS);
  job.lastError = { code: null, message: null, retryable: true, at: null };
  await job.save();
  invalidateReservedCache();

  return {
    media: media ? mediaToClient(media) : null,
    mediaCount: vault?.media.length || 0,
    job: serializeJob(job),
  };
}

export async function completeJob(jobId, vaultId, req = null) {
  const job = await getJobForVault(jobId, vaultId);
  return finalizeJob(job, req);
}

export async function failJob(jobId, vaultId, { code, message, retryable } = {}) {
  const job = await getJobForVault(jobId, vaultId);
  if (["completed", "cancelled", "expired"].includes(job.status)) {
    return serializeJob(job);
  }
  job.attempts += 1;
  job.lastError = {
    code: String(code || "UPLOAD_FAILED").slice(0, 80),
    message: String(message || "Upload failed").slice(0, 300),
    retryable: retryable !== false,
    at: new Date(),
  };

  const isQuota = /quota|storage full|STORAGE_FULL/i.test(job.lastError.code + " " + job.lastError.message);
  if (isQuota && job.autoRetryRound < 3) {
    try {
      const nextKey = await pickAccountForMigration({
        excludeKey: job.storageAccountKey,
        fileSize: job.fileSize,
      });
      if (nextKey) {
        job.storageAccountKey = nextKey;
        job.publicId = `${folderForVault(vaultId)}/${uuid()}`;
        job.uploadId = uuid();
        job.uploadedChunks = [];
        job.bytesUploaded = 0;
        job.autoRetryRound += 1;
        job.status = "retrying";
        await job.save();
        return serializeJob(job, { includeSignature: await buildSignature(job) });
      }
    } catch {
      /* fall through */
    }
  }

  if (job.lastError.retryable && job.autoRetryRound < 3) {
    job.status = "retrying";
  } else {
    job.status = "failed";
    if (job.lastError.retryable) job.autoRetryRound += 1;
  }
  await job.save();
  return serializeJob(job);
}

export async function reassignJob(jobId, vaultId) {
  const job = await getJobForVault(jobId, vaultId);
  if (["completed", "cancelled", "expired"].includes(job.status)) {
    throw new AppError(`Job is ${job.status}`, 409, "JOB_CLOSED");
  }
  const nextKey = await pickAccountForMigration({
    excludeKey: job.storageAccountKey,
    fileSize: job.fileSize,
  });
  if (!nextKey) throw storageFull();

  job.storageAccountKey = nextKey;
  job.publicId = `${folderForVault(vaultId)}/${uuid()}`;
  job.uploadId = uuid();
  job.uploadedChunks = [];
  job.bytesUploaded = 0;
  job.status = "created";
  job.autoRetryRound += 1;
  await job.save();
  invalidateReservedCache();
  return serializeJob(job, { includeSignature: await buildSignature(job) });
}

export async function cancelJob(jobId, vaultId) {
  const job = await getJobForVault(jobId, vaultId);
  if (!["completed", "cancelled", "expired"].includes(job.status)) {
    job.status = "cancelled";
    job.lastError = {
      code: "CANCELLED",
      message: "Cancelled by the user",
      retryable: false,
      at: new Date(),
    };
    await job.save();
    invalidateReservedCache();
  }
  return serializeJob(job);
}

export async function listJobs(vaultId, { status, cursor, limit = 50 } = {}) {
  const query = { vaultId };
  if (status) {
    const statuses = String(status).split(",").filter(Boolean);
    query.status = statuses.length > 1 ? { $in: statuses } : statuses[0];
  }
  if (cursor) {
    const cursorDate = new Date(cursor);
    if (!Number.isNaN(cursorDate.getTime())) query.updatedAt = { $lt: cursorDate };
  }
  const jobs = await UploadJob.find(query)
    .sort({ updatedAt: -1 })
    .limit(Math.min(Number(limit) || 50, 100));
  const nextCursor = jobs.length ? jobs[jobs.length - 1].updatedAt.toISOString() : null;
  return { jobs: jobs.map((job) => serializeJob(job)), nextCursor };
}

export async function reconcileVault(vaultId, req = null) {
  const jobs = await UploadJob.find({
    vaultId,
    status: { $in: ["uploaded", "finalizing", "stalled", "retrying"] },
  }).limit(25);

  let finalized = 0;
  let pending = 0;
  for (const job of jobs) {
    try {
      await finalizeJob(job, req);
      finalized += 1;
    } catch {
      pending += 1;
    }
  }
  return { checked: jobs.length, finalized, pending };
}

export { buildSignature };
