import crypto from "crypto";
import { UploadJob } from "../models/UploadJob.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { AppError } from "../utils/errors.js";
import { activeVaultExists } from "../utils/vault.js";
import {
  CHUNK_SIZE,
  MAX_CHUNKS,
  MAX_FILE_SIZE,
  SINGLE_UPLOAD_THRESHOLD,
  assertOwnedPublicId,
  assertVaultId,
  buildSignature,
  createJobs,
  getMaxUploadFileBytes,
  normalizeResourceType,
  parseFileSize,
} from "../services/uploadJobService.js";
import { findResource, signUpload, getAccountCredentials } from "../services/cloudinaryClient.js";
import { getStorageSettingsDoc, pickAccountForUpload } from "../services/storageRouter.js";

export { MAX_FILE_SIZE, CHUNK_SIZE, SINGLE_UPLOAD_THRESHOLD, MAX_CHUNKS };

async function assertVaultExists(vaultId) {
  if (!(await activeVaultExists(vaultId))) {
    throw new AppError("Vault not found", 404, "VAULT_NOT_FOUND");
  }
}

/**
 * Legacy single-upload signature. Creates a lightweight UploadJob so the file
 * is bound to one storage account for its whole life, then returns the exact
 * legacy response shape (plus `job_id`).
 */
export const getUploadSignature = asyncHandler(async (req, res) => {
  const { vaultId, fileName, fileSize, resourceType = "auto", folderId = null } = req.body;

  assertVaultId(vaultId);
  await assertVaultExists(vaultId);

  if (typeof fileName !== "string" || !fileName.trim()) {
    throw new AppError("fileName is required", 400, "VALIDATION_ERROR");
  }

  const storageSettings = await getStorageSettingsDoc();
  const size = parseFileSize(fileSize, getMaxUploadFileBytes(storageSettings));
  const [job] = await createJobs({
    vaultId,
    batchId: null,
    deviceId: req.headers["x-client-device-id"] || null,
    deviceName: req.headers["x-client-device-name"] || null,
    configuredStorageSettings: storageSettings,
    files: [
      {
        clientId: `legacy_${crypto.randomUUID()}`,
        fileName,
        fileSize: size,
        resourceType: normalizeResourceType(resourceType),
        folderId,
      },
    ],
  });

  const signature = job.signature;
  res.json({ success: true, ...signature });
});

export const getChunkedUploadSignature = asyncHandler(async (req, res) => {
  const { vaultId, publicId, chunkIndex, totalChunks, fileSize, resourceType = "auto" } = req.body;

  assertVaultId(vaultId);
  assertOwnedPublicId(publicId, vaultId);
  await assertVaultExists(vaultId);

  const chunkCount = Number(totalChunks);
  const index = Number(chunkIndex);

  if (!Number.isInteger(chunkCount) || chunkCount < 1 || chunkCount > MAX_CHUNKS) {
    throw new AppError("Invalid totalChunks", 400, "VALIDATION_ERROR");
  }
  if (!Number.isInteger(index) || index < 0 || index >= chunkCount) {
    throw new AppError("Invalid chunkIndex", 400, "VALIDATION_ERROR");
  }

  const size = parseFileSize(
    fileSize,
    getMaxUploadFileBytes(await getStorageSettingsDoc()),
  );
  const expectedChunks = Math.max(1, Math.ceil(size / CHUNK_SIZE));
  if (chunkCount !== expectedChunks) {
    throw new AppError("totalChunks does not match fileSize", 400, "VALIDATION_ERROR");
  }

  // A stale client may re-sign a chunk for a job created by /sign or /jobs.
  const job = await UploadJob.findOne({ vaultId, publicId });
  const accountKey = job?.storageAccountKey || (await pickAccountForUpload({ vaultId, fileSize: size }));

  const timestamp = Math.floor(Date.now() / 1000);
  // publicId already includes the folder — do not sign/send `folder` too, or
  // Cloudinary duplicates the path in the stored asset.
  const signature = await signUpload(accountKey, { public_id: publicId, timestamp });
  const { cloudName, apiKey } = await getAccountCredentials(accountKey);

  res.json({
    success: true,
    signature,
    timestamp,
    api_key: apiKey,
    cloud_name: cloudName,
    resource_type: normalizeResourceType(resourceType),
    public_id: publicId,
    upload_id: job?.uploadId || publicId,
    chunk_size: CHUNK_SIZE,
    total_chunks: chunkCount,
    ...(job ? { job_id: job.jobId } : {}),
  });
});

export const completeChunkedUpload = asyncHandler(async (req, res) => {
  const { vaultId, publicId, resourceType = "auto" } = req.body;

  assertVaultId(vaultId);
  assertOwnedPublicId(publicId, vaultId);

  const job = await UploadJob.findOne({ vaultId, publicId });
  const accountKey = job?.storageAccountKey || "default";
  const type = normalizeResourceType(resourceType);

  const found = await findResource(
    accountKey,
    publicId,
    type === "auto" ? null : type,
  );

  if (!found?.result?.secure_url) {
    throw new AppError("Cloudinary has not finished processing this upload", 502, "ASSET_NOT_READY");
  }

  if (job && ["created", "uploading", "retrying"].includes(job.status)) {
    job.status = "uploaded";
    job.heartbeatAt = new Date();
    await job.save();
  }

  res.json({ success: true, result: found.result });
});

/**
 * Asset deletion is disabled by design: media is archived, never destroyed.
 * No first-party caller remains; stale clients receive an explicit 410.
 */
export const deleteUpload = asyncHandler(async (_req, res) => {
  res.status(410).json({
    success: false,
    message:
      "Direct asset deletion is disabled. Deleted media is moved to the secure admin archive.",
    code: "DESTROY_DISABLED",
  });
});
