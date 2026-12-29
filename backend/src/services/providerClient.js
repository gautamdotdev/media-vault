import { StorageAccount } from "../models/StorageAccount.js";
import { AppError } from "../utils/errors.js";
import {
  deleteAsset,
  getAccountCredentials,
  findResource,
  signUpload,
  signedDeliveryUrl,
} from "./cloudinaryClient.js";
import {
  presignR2Url,
  r2GetObjectBuffer,
  r2HeadBucket,
  r2HeadObject,
  r2DeleteObject,
  r2PublicUrl,
  r2PutObject,
} from "./r2Client.js";

const UPLOAD_TTL_SECONDS = 60 * 60;
const DOWNLOAD_TTL_SECONDS = 10 * 60;

export async function deleteProviderAsset(accountKey, publicId, { resourceType = "image" } = {}) {
  if (!publicId) return;
  const credentials = await getAccountCredentials(accountKey);
  if ((credentials.provider || "cloudinary") === "cloudinary") {
    await deleteAsset(accountKey, publicId, { resourceType });
    return;
  }
  if (credentials.provider === "r2") {
    await r2DeleteObject(credentials, publicId);
    return;
  }
  throw new AppError(`Unsupported storage provider for account ${accountKey}`, 400, "VALIDATION_ERROR");
}

export async function getAccountProvider(key) {
  if (!key || key === "default") return "cloudinary";
  const account = await StorageAccount.findOne({ key }).select("provider").lean();
  return account?.provider || "cloudinary";
}

export async function buildProviderUploadSignature(accountKey, job) {
  const credentials = await getAccountCredentials(accountKey);
  if ((credentials.provider || "cloudinary") === "cloudinary") {
    const timestamp = Math.floor(Date.now() / 1000);
    const params = { public_id: job.publicId, timestamp };
    const signature = await signUpload(accountKey, params);
    return {
      provider: "cloudinary",
      signature,
      timestamp,
      api_key: credentials.apiKey,
      cloud_name: credentials.cloudName,
      resource_type: job.resourceType || "auto",
      public_id: job.publicId,
      upload_id: job.uploadId,
      chunked: job.chunked,
      chunk_size: job.chunkSize || 6 * 1024 * 1024,
      total_chunks: job.totalChunks || 1,
      max_file_size: job.fileSize,
      signatureExpiresAt: new Date(Date.now() + UPLOAD_TTL_SECONDS * 1000).toISOString(),
      job_id: job.jobId,
    };
  }

  const uploadUrl = presignR2Url(credentials, "PUT", job.publicId, {
    expiresIn: UPLOAD_TTL_SECONDS,
  });
  return {
    provider: "r2",
    upload_url: uploadUrl,
    method: "PUT",
    headers: {},
    resource_type: job.resourceType || "auto",
    public_id: job.publicId,
    upload_id: job.uploadId,
    chunked: false,
    chunk_size: 0,
    total_chunks: 1,
    max_file_size: job.fileSize,
    signatureExpiresAt: new Date(Date.now() + UPLOAD_TTL_SECONDS * 1000).toISOString(),
    job_id: job.jobId,
  };
}

export async function resolveProviderAsset(accountKey, publicId, preferredType = null) {
  const credentials = await getAccountCredentials(accountKey);
  if ((credentials.provider || "cloudinary") === "cloudinary") {
    return findResource(accountKey, publicId, preferredType);
  }
  const head = await r2HeadObject(credentials, publicId);
  if (!head) return null;
  const resourceType = preferredType && preferredType !== "raw" ? preferredType : "image";
  return {
    resourceType,
    result: {
      public_id: publicId,
      secure_url: r2PublicUrl(credentials, publicId),
      bytes: head.contentLength || 0,
      resource_type: resourceType,
      format: publicId.includes(".") ? publicId.split(".").pop() : null,
      width: null,
      height: null,
    },
  };
}

export async function pingProvider(accountKey) {
  const credentials = await getAccountCredentials(accountKey);
  if ((credentials.provider || "cloudinary") === "cloudinary") {
    const { ping } = await import("./cloudinaryClient.js");
    return ping(accountKey);
  }
  return r2HeadBucket(credentials);
}

export async function providerUsage(accountKey) {
  const credentials = await getAccountCredentials(accountKey);
  if ((credentials.provider || "cloudinary") === "cloudinary") {
    const { usage } = await import("./cloudinaryClient.js");
    return usage(accountKey);
  }
  const account = await StorageAccount.findOne({ key: accountKey }).lean();
  return {
    storageBytes: Number(account?.trackedBytes || 0),
    bandwidthBytes: null,
    transformations: null,
    credits: null,
    plan: "Cloudflare R2",
    fetchedAt: new Date(),
    error: null,
  };
}

export async function providerSignedDownloadUrl(accountKey, publicId, { expiresIn = DOWNLOAD_TTL_SECONDS } = {}) {
  const credentials = await getAccountCredentials(accountKey);
  if ((credentials.provider || "cloudinary") === "cloudinary") {
    return signedDeliveryUrl(accountKey, publicId, { resourceType: "image" });
  }
  return presignR2Url(credentials, "GET", publicId, { expiresIn });
}

export async function copyAssetBetweenAccounts({
  sourceAccountKey,
  sourcePublicId,
  sourceUrl,
  targetAccountKey,
  targetPublicId,
  resourceType = "image",
}) {
  const sourceCreds = await getAccountCredentials(sourceAccountKey);
  const targetCreds = await getAccountCredentials(targetAccountKey);
  let fetchUrl = sourceUrl;
  if (!fetchUrl || sourceCreds.provider !== "cloudinary") {
    fetchUrl = await providerSignedDownloadUrl(sourceAccountKey, sourcePublicId, {
      expiresIn: DOWNLOAD_TTL_SECONDS,
    });
  }

  if ((targetCreds.provider || "cloudinary") === "cloudinary") {
    const { uploadFromUrl } = await import("./cloudinaryClient.js");
    const result = await uploadFromUrl(targetAccountKey, fetchUrl, {
      public_id: targetPublicId,
      resource_type: resourceType === "video" ? "video" : resourceType === "raw" ? "raw" : "image",
      overwrite: true,
    });
    return {
      publicId: result.public_id,
      url: result.secure_url || null,
      sizeBytes: Number(result.bytes) || 0,
      format: result.format || null,
      resourceType,
    };
  }

  let buffer;
  let contentType;
  if (sourceCreds.provider === "cloudinary") {
    const response = await fetch(fetchUrl);
    if (!response.ok) {
      throw new AppError(
        `Could not fetch source asset for replication (${response.status})`,
        502,
        "REPLICATION_FAILED",
      );
    }
    buffer = Buffer.from(await response.arrayBuffer());
    contentType = response.headers.get("content-type") || undefined;
  } else {
    buffer = await r2GetObjectBuffer(sourceCreds, sourcePublicId);
    contentType = undefined;
  }
  await r2PutObject(
    targetCreds,
    targetPublicId,
    buffer,
    contentType || (resourceType === "video" ? "video/mp4" : "image/jpeg"),
  );
  return {
    publicId: targetPublicId,
    url: r2PublicUrl(targetCreds, targetPublicId),
    sizeBytes: buffer.byteLength,
    format: targetPublicId.includes(".") ? targetPublicId.split(".").pop() : null,
    resourceType,
  };
}
