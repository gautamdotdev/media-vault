import crypto from "crypto";
import { v2 as cloudinary } from "cloudinary";
import { env } from "../config/config.js";
import { StorageAccount } from "../models/StorageAccount.js";
import { decryptSecret } from "./cryptoService.js";
import { AppError, classifyCloudinaryError } from "../utils/errors.js";

/**
 * Per-account Cloudinary client.
 *
 * The global `cloudinary.config()` is never mutated per request (that would race
 * across concurrent requests). Every call passes cloud_name/api_key/api_secret
 * explicitly; the SDK merges these over the global config.
 */

const DEFAULT_KEY = "default";
const CREDENTIAL_TTL_MS = 60 * 1000;
const CALL_TIMEOUT_MS = 8000;

const credentialCache = new Map();

export function invalidateCredentialCache(key) {
  if (key) credentialCache.delete(key);
  else credentialCache.clear();
}

function envCredentials() {
  if (!env.cloudinaryCloudName || !env.cloudinaryApiKey || !env.cloudinaryApiSecret) {
    throw new AppError(
      "Cloudinary environment variables are not configured",
      500,
      "FEATURE_NOT_CONFIGURED",
    );
  }
  return {
    cloudName: env.cloudinaryCloudName,
    apiKey: env.cloudinaryApiKey,
    apiSecret: env.cloudinaryApiSecret,
  };
}

export async function getAccountCredentials(key = DEFAULT_KEY) {
  const accountKey = key || DEFAULT_KEY;
  const cached = credentialCache.get(accountKey);
  if (cached && cached.expiresAt > Date.now()) return cached.credentials;

  let credentials;
  if (accountKey === DEFAULT_KEY) {
    credentials = { provider: "cloudinary", ...envCredentials() };
  } else {
    const account = await StorageAccount.findOne({ key: accountKey })
      .select("+apiKeyEnc +apiSecretEnc +accessKeyIdEnc +secretAccessKeyEnc")
      .lean();
    if (!account) {
      throw new AppError(`Storage account ${accountKey} was not found`, 404, "ACCOUNT_NOT_FOUND");
    }
    const provider = account.provider || "cloudinary";
    if (provider === "cloudinary") {
      if (!account.apiKeyEnc || !account.apiSecretEnc) {
        throw new AppError(
          `Storage account ${accountKey} has no stored credentials`,
          409,
          "ACCOUNT_RETIRED",
        );
      }
      credentials = {
        provider,
        cloudName: account.cloudName,
        apiKey: decryptSecret(account.apiKeyEnc, account.key),
        apiSecret: decryptSecret(account.apiSecretEnc, account.key),
      };
    } else {
      if (!account.accessKeyIdEnc || !account.secretAccessKeyEnc) {
        throw new AppError(
          `Storage account ${accountKey} has no stored credentials`,
          409,
          "ACCOUNT_RETIRED",
        );
      }
      credentials = {
        provider,
        bucket: account.bucket || null,
        region: account.region || (provider === "r2" ? "auto" : "us-east-1"),
        endpoint: account.endpoint || null,
        publicBaseUrl: account.publicBaseUrl || null,
        accessKeyId: decryptSecret(account.accessKeyIdEnc, account.key),
        secretAccessKey: decryptSecret(account.secretAccessKeyEnc, account.key),
        cloudName: account.cloudName,
        apiKey: null,
        apiSecret: null,
      };
    }
  }

  credentialCache.set(accountKey, {
    credentials,
    expiresAt: Date.now() + CREDENTIAL_TTL_MS,
  });
  return credentials;
}

/** Build per-call SDK options (never logged, never returned). */
export async function sdkOptions(key = DEFAULT_KEY) {
  const { cloudName, apiKey, apiSecret } = await getAccountCredentials(key);
  return { cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret };
}

export async function publicAccountInfo(key = DEFAULT_KEY) {
  const { cloudName, apiKey } = await getAccountCredentials(key);
  return { cloudName, apiKey };
}

function withTimeout(promise, label, ms = CALL_TIMEOUT_MS) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(
        new AppError(`Cloudinary ${label} timed out`, 504, "TRANSIENT"),
      );
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function call(label, fn) {
  try {
    return await withTimeout(fn(), label);
  } catch (error) {
    if (error instanceof AppError) throw error;
    const classified = classifyCloudinaryError(error);
    const detail =
      (error && typeof error === "object" && error.error && error.error.message) ||
      error?.message ||
      "unknown error";
    throw new AppError(
      `Cloudinary ${label} failed: ${detail}`,
      classified.status >= 400 && classified.status < 600 ? classified.status : 502,
      classified.code,
      { retryable: classified.retryable },
    );
  }
}

/** SHA-1 signature — identical to the legacy implementation. */
export function signParams(params, apiSecret) {
  const stringToSign = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("&");
  return crypto.createHash("sha1").update(stringToSign + apiSecret).digest("hex");
}

export async function signUpload(key, params) {
  const { apiSecret } = await getAccountCredentials(key);
  return signParams(params, apiSecret);
}

export async function resource(key, publicId, resourceType = "image") {
  const options = { ...(await sdkOptions(key)), resource_type: resourceType };
  return call("resource", () => cloudinary.api.resource(publicId, options));
}

export async function resourceExists(key, publicId, resourceType = "image") {
  try {
    await resource(key, publicId, resourceType);
    return true;
  } catch (error) {
    if (error.code === "NOT_FOUND") return false;
    throw error;
  }
}

/** Try image → video → raw so callers do not need to know the type. */
export async function findResource(key, publicId, preferredType = null) {
  const types = preferredType
    ? [preferredType, preferredType === "image" ? "video" : "image", "raw"]
    : ["image", "video", "raw"];
  let lastError = null;
  for (const type of [...new Set(types)]) {
    try {
      const result = await resource(key, publicId, type);
      if (result) return { result, resourceType: type };
    } catch (error) {
      lastError = error;
      if (error.code !== "NOT_FOUND") throw error;
    }
  }
  if (lastError && lastError.code !== "NOT_FOUND") throw lastError;
  return null;
}

export async function ping(key = DEFAULT_KEY) {
  const options = await sdkOptions(key);
  return call("ping", () => cloudinary.api.ping(options));
}

export async function usage(key = DEFAULT_KEY) {
  const options = await sdkOptions(key);
  const result = await call("usage", () => cloudinary.api.usage(options));
  return {
    storageBytes: result?.storage?.usage ?? null,
    bandwidthBytes: result?.bandwidth?.usage ?? null,
    transformations: result?.transformations?.usage ?? null,
    credits: result?.credits?.usage ?? null,
    plan: result?.plan ?? null,
    fetchedAt: new Date(),
    error: null,
  };
}

export async function renameAsset(key, fromPublicId, toPublicId, { resourceType = "image" } = {}) {
  const options = {
    ...(await sdkOptions(key)),
    type: "upload",
    to_type: "authenticated",
    resource_type: resourceType,
    invalidate: true,
    overwrite: false,
  };
  return call("rename", () => cloudinary.uploader.rename(fromPublicId, toPublicId, options));
}

/**
 * Rename an asset while keeping it in Cloudinary's `upload` delivery type.
 * Used to repair assets stored under a duplicated folder path.
 */
export async function renameUploadPath(
  key,
  fromPublicId,
  toPublicId,
  { resourceType = "image" } = {},
) {
  const options = {
    ...(await sdkOptions(key)),
    type: "upload",
    resource_type: resourceType,
    invalidate: true,
    overwrite: false,
  };
  return call("rename", () => cloudinary.uploader.rename(fromPublicId, toPublicId, options));
}

export async function uploadFromUrl(key, sourceUrl, options = {}) {
  const sdk = {
    ...(await sdkOptions(key)),
    type: "upload",
    overwrite: false,
    invalidate: true,
    ...options,
  };
  return call("upload", () => cloudinary.uploader.upload(sourceUrl, sdk));
}

export async function deleteAsset(key, publicId, { resourceType = "image" } = {}) {
  const options = {
    ...(await sdkOptions(key)),
    resource_type: resourceType,
    type: "upload",
    invalidate: true,
  };
  const result = await call("delete", () => cloudinary.uploader.destroy(publicId, options));
  if (result?.result !== "ok" && result?.result !== "not found") {
    throw new AppError(
      `Cloudinary did not confirm deletion of ${publicId}`,
      502,
      "STORAGE_DELETE_FAILED",
    );
  }
  return result;
}

export async function privateDownloadUrl(
  key,
  publicId,
  format,
  { resourceType = "image", attachment = false, expiresAt } = {},
) {
  const options = {
    ...(await sdkOptions(key)),
    resource_type: resourceType,
    type: "authenticated",
    attachment: attachment ? true : undefined,
    expires_at: expiresAt ? Math.floor(new Date(expiresAt).getTime() / 1000) : undefined,
  };
  return cloudinary.utils.private_download_url(publicId, format || undefined, options);
}

export async function signedDeliveryUrl(key, publicId, { resourceType = "image" } = {}) {
  const options = {
    ...(await sdkOptions(key)),
    resource_type: resourceType,
    type: "authenticated",
    sign_url: true,
    secure: true,
  };
  return cloudinary.url(publicId, options);
}

export { DEFAULT_KEY };
