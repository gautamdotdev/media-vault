import { asyncHandler } from "../utils/asyncHandler.js";
import { AppError } from "../utils/errors.js";
import { activeVaultExists } from "../utils/vault.js";
import {
  cancelJob,
  completeJob,
  createJobs,
  failJob,
  getJobForVault,
  listJobs,
  reassignJob,
  reconcileVault,
  recordProgress,
  refreshJobSignature,
  serializeJob,
} from "../services/uploadJobService.js";
import { maybeSweep } from "../services/sweeper.js";

async function assertActiveVault(vaultId) {
  if (!(await activeVaultExists(vaultId))) {
    throw new AppError("Vault not found", 404, "VAULT_NOT_FOUND");
  }
}

export const createUploadJobs = asyncHandler(async (req, res) => {
  const { vaultId, batchId, deviceId, deviceName, folderId, files } = req.body;
  await assertActiveVault(vaultId);
  const jobs = await createJobs({ vaultId, batchId, deviceId, deviceName, folderId, files });
  void maybeSweep();
  res.status(201).json({ success: true, jobs });
});

export const getUploadJobs = asyncHandler(async (req, res) => {
  const query = req.validatedQuery ?? req.query;
  const vaultId = query.vaultId || req.vaultId;
  const result = await listJobs(vaultId, {
    status: query.status,
    cursor: query.cursor,
    limit: query.limit,
  });
  void maybeSweep();
  res.json({ success: true, ...result });
});

export const getUploadJob = asyncHandler(async (req, res) => {
  const job = await getJobForVault(req.params.jobId, req.vaultId);
  res.json({ success: true, job: serializeJob(job) });
});

export const signUploadJob = asyncHandler(async (req, res) => {
  const signature = await refreshJobSignature(req.params.jobId, req.vaultId);
  res.json({ success: true, ...signature });
});

export const reportUploadProgress = asyncHandler(async (req, res) => {
  const job = await recordProgress(req.params.jobId, req.vaultId, req.body);
  res.json({ success: true, job });
});

export const completeUploadJob = asyncHandler(async (req, res) => {
  const result = await completeJob(req.params.jobId, req.vaultId, req);
  res.json({ success: true, ...result });
});

export const failUploadJob = asyncHandler(async (req, res) => {
  const job = await failJob(req.params.jobId, req.vaultId, req.body);
  res.json({ success: true, job });
});

export const reassignUploadJob = asyncHandler(async (req, res) => {
  const job = await reassignJob(req.params.jobId, req.vaultId);
  res.json({ success: true, job });
});

export const cancelUploadJob = asyncHandler(async (req, res) => {
  const job = await cancelJob(req.params.jobId, req.vaultId);
  res.json({ success: true, job });
});

export const reconcileUploadJobs = asyncHandler(async (req, res) => {
  const vaultId = req.body?.vaultId || req.vaultId;
  await assertActiveVault(vaultId);
  const result = await reconcileVault(vaultId, req);
  res.json({ success: true, ...result });
});
