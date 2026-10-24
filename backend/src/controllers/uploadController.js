import crypto from "crypto";
import { cloudinary } from "../config/cloudinary.js";
import { Vault } from "../models/Vault.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const MAX_FILE_SIZE = 500 * 1024 * 1024; // 500 MB
export const CHUNK_SIZE = 6 * 1024 * 1024; // 6 MB
export const SINGLE_UPLOAD_THRESHOLD = 20 * 1024 * 1024; // 20 MB
export const MAX_CHUNKS = Math.ceil(MAX_FILE_SIZE / CHUNK_SIZE);

const VAULT_FOLDER_PREFIX = "media-vault";

function httpError(status, message) {
  const error = new Error(message);
  error.statusCode = status;
  return error;
}

function assertVaultId(vaultId) {
  if (typeof vaultId !== "string" || !/^[A-Za-z0-9_-]{4,64}$/.test(vaultId)) {
    throw httpError(400, "A valid vaultId is required");
  }
  return vaultId;
}

function folderForVault(vaultId) {
  return `${VAULT_FOLDER_PREFIX}/${vaultId}`;
}

function assertOwnedPublicId(publicId, vaultId) {
  const prefix = `${folderForVault(vaultId)}/`;
  if (typeof publicId !== "string" || !publicId.startsWith(prefix)) {
    throw httpError(400, "publicId does not belong to this vault");
  }
  if (publicId.length > 300 || publicId.includes("..")) {
    throw httpError(400, "Invalid publicId");
  }
  return publicId;
}

function signCloudinaryParams(params, apiSecret) {
  const stringToSign = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("&");

  return crypto.createHash("sha1").update(stringToSign + apiSecret).digest("hex");
}

function cloudinaryCredentials() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (!cloudName || !apiKey || !apiSecret) {
    throw httpError(500, "Cloudinary environment variables are not configured");
  }

  return { cloudName, apiKey, apiSecret };
}

function normalizeResourceType(resourceType) {
  return resourceType === "video" || resourceType === "image" ? resourceType : "auto";
}

function parseFileSize(fileSize) {
  const size = Number(fileSize);
  if (!Number.isFinite(size) || size <= 0) {
    throw httpError(400, "fileSize must be a positive number");
  }
  if (size > MAX_FILE_SIZE) {
    throw httpError(413, `File exceeds the maximum allowed size of ${MAX_FILE_SIZE / (1024 * 1024)}MB`);
  }
  return Math.ceil(size);
}

async function assertVaultExists(vaultId) {
  const exists = await Vault.exists({ vaultId });
  if (!exists) {
    throw httpError(404, "Vault not found");
  }
}

export const getUploadSignature = asyncHandler(async (req, res) => {
  const { vaultId, fileName, fileSize, resourceType = "auto" } = req.body;

  assertVaultId(vaultId);
  await assertVaultExists(vaultId);

  if (typeof fileName !== "string" || !fileName.trim()) {
    throw httpError(400, "fileName is required");
  }

  const size = parseFileSize(fileSize);
  const { cloudName, apiKey, apiSecret } = cloudinaryCredentials();

  const folder = folderForVault(vaultId);
  const publicId = `${folder}/${crypto.randomUUID()}`;
  const timestamp = Math.floor(Date.now() / 1000);

  const paramsToSign = { folder, public_id: publicId, timestamp };
  const signature = signCloudinaryParams(paramsToSign, apiSecret);

  const chunked = size > SINGLE_UPLOAD_THRESHOLD;
  const totalChunks = chunked ? Math.ceil(size / CHUNK_SIZE) : 1;

  res.json({
    success: true,
    signature,
    timestamp,
    api_key: apiKey,
    cloud_name: cloudName,
    folder,
    resource_type: normalizeResourceType(resourceType),
    public_id: publicId,
    chunked,
    chunk_size: CHUNK_SIZE,
    total_chunks: totalChunks,
    max_file_size: MAX_FILE_SIZE,
  });
});

export const getChunkedUploadSignature = asyncHandler(async (req, res) => {
  const { vaultId, publicId, chunkIndex, totalChunks, fileSize, resourceType = "auto" } = req.body;

  assertVaultId(vaultId);
  assertOwnedPublicId(publicId, vaultId);
  await assertVaultExists(vaultId);

  const chunkCount = Number(totalChunks);
  const index = Number(chunkIndex);

  if (!Number.isInteger(chunkCount) || chunkCount < 1 || chunkCount > MAX_CHUNKS) {
    throw httpError(400, "Invalid totalChunks");
  }
  if (!Number.isInteger(index) || index < 0 || index >= chunkCount) {
    throw httpError(400, "Invalid chunkIndex");
  }

  const size = parseFileSize(fileSize);
  const expectedChunks = Math.max(1, Math.ceil(size / CHUNK_SIZE));
  if (chunkCount !== expectedChunks) {
    throw httpError(400, "totalChunks does not match fileSize");
  }

  const { cloudName, apiKey, apiSecret } = cloudinaryCredentials();
  const folder = folderForVault(vaultId);
  const timestamp = Math.floor(Date.now() / 1000);

  // Cloudinary chunked uploads are authenticated exactly like a normal upload.
  // The chunk boundaries travel in Content-Range / X-Unique-Upload-Id headers,
  // not in the signed body, so they must not be added to the signature.
  const paramsToSign = { folder, public_id: publicId, timestamp };
  const signature = signCloudinaryParams(paramsToSign, apiSecret);

  res.json({
    success: true,
    signature,
    timestamp,
    api_key: apiKey,
    cloud_name: cloudName,
    folder,
    resource_type: normalizeResourceType(resourceType),
    public_id: publicId,
    chunk_size: CHUNK_SIZE,
    total_chunks: chunkCount,
  });
});

export const completeChunkedUpload = asyncHandler(async (req, res) => {
  const { vaultId, publicId, resourceType = "auto" } = req.body;

  assertVaultId(vaultId);
  assertOwnedPublicId(publicId, vaultId);

  const type = normalizeResourceType(resourceType);
  const lookupType = type === "auto" ? "image" : type;

  const result = await cloudinary.api.resource(publicId, {
    resource_type: lookupType,
  });

  if (!result?.secure_url) {
    throw httpError(502, "Cloudinary has not finished processing this upload");
  }

  res.json({ success: true, result });
});

export const deleteUpload = asyncHandler(async (req, res) => {
  const { publicId, vaultId, resourceType = "image" } = req.body;

  assertVaultId(vaultId);
  assertOwnedPublicId(publicId, vaultId);

  const result = await cloudinary.uploader.destroy(publicId, {
    resource_type: resourceType === "video" ? "video" : "image",
  });

  res.json({ success: true, result });
});
