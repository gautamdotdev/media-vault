import { nanoid } from "../utils/id.js";
import { env } from "../config/config.js";
import { StorageAccount } from "../models/StorageAccount.js";
import {
  encryptSecret,
  maskKey,
  requireEncryption,
} from "./cryptoService.js";
import { invalidateCredentialCache } from "./cloudinaryClient.js";
import { getAccountProvider, pingProvider, providerUsage } from "./providerClient.js";
import { AppError } from "../utils/errors.js";

const DEFAULT_KEY = "default";

/**
 * Ensure the env Cloudinary account exists as `default`.
 * Idempotent; called once per process after a successful DB connection.
 */
export async function ensureDefaultAccount() {
  if (!env.cloudinaryCloudName || !env.cloudinaryApiKey || !env.cloudinaryApiSecret) return null;

  const existing = await StorageAccount.findOne({ key: DEFAULT_KEY });
  if (existing) {
    if (existing.provider !== "cloudinary") {
      existing.provider = "cloudinary";
    }
    if (existing.cloudName !== env.cloudinaryCloudName) {
      existing.health = {
        ...(existing.health || {}),
        state: "degraded",
        lastError:
          "Environment Cloudinary credentials changed since this account was recorded. Restart/verify the deployment env.",
        checkedAt: new Date(),
      };
      await existing.save();
    }
    return existing;
  }

  try {
    return await StorageAccount.create({
      key: DEFAULT_KEY,
      label: "Default (env)",
      source: "env",
      provider: "cloudinary",
      cloudName: env.cloudinaryCloudName,
      apiKeyLast4: maskKey(env.cloudinaryApiKey),
      status: "active",
      priority: 10,
      health: { state: "ok", checkedAt: null, lastError: null },
    });
  } catch (error) {
    // Unique index race between instances — read the winner.
    if (error?.code === 11000) return StorageAccount.findOne({ key: DEFAULT_KEY });
    throw error;
  }
}

export async function getAccountOrThrow(key) {
  const account = await StorageAccount.findOne({ key });
  if (!account) throw new AppError(`Storage account ${key} was not found`, 404, "ACCOUNT_NOT_FOUND");
  return account;
}

/** Whitelisted serializer — secrets can never leak through this. */
export function serializeAccount(account, { includeUsage = true } = {}) {
  const source = typeof account.toObject === "function" ? account.toObject() : account;
  const usedBytes = Math.max(
    Number(source.trackedBytes || 0) + Number(source.archivedBytes || 0),
    Number(source.usageSnapshot?.storageBytes || 0),
  );
  return {
    key: source.key,
    label: source.label,
    source: source.source,
    provider: source.provider || "cloudinary",
    cloudName: source.cloudName,
    bucket: source.bucket || null,
    region: source.region || null,
    endpoint: source.endpoint || null,
    publicBaseUrl: source.publicBaseUrl || null,
    apiKeyLast4: source.apiKeyLast4 || null,
    accessKeyLast4: source.accessKeyLast4 || null,
    status: source.status,
    priority: source.priority,
    weight: source.weight,
    capacityBytes: source.capacityBytes ?? null,
    maxFileBytes: source.maxFileBytes ?? null,
    trackedBytes: source.trackedBytes || 0,
    assetCount: source.assetCount || 0,
    archivedBytes: source.archivedBytes || 0,
    archivedCount: source.archivedCount || 0,
    supersededCount: source.supersededCount || 0,
    replicaBytes: source.replicaBytes || 0,
    replicaCount: source.replicaCount || 0,
    usedBytes,
    usagePct:
      source.capacityBytes && source.capacityBytes > 0
        ? Math.min(100, Math.round((usedBytes / source.capacityBytes) * 100))
        : null,
    usage: includeUsage ? source.usageSnapshot || null : null,
    health: source.health || { state: "ok", checkedAt: null, lastError: null },
    canRemove: source.key !== DEFAULT_KEY,
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
  };
}

export async function listAccounts() {
  const accounts = await StorageAccount.find().sort({ priority: 1, createdAt: 1 });
  return accounts.map((account) => serializeAccount(account));
}

export async function testCredentials(payload) {
  const provider = payload.provider || "cloudinary";
  if (provider === "cloudinary") {
    const { cloudName, apiKey, apiSecret } = payload;
    const { v2 } = await import("cloudinary");
    const options = { cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret };
    try {
      await Promise.race([
        v2.api.ping(options),
        new Promise((_, reject) =>
          setTimeout(() => reject(new AppError("Connection test timed out", 504, "TRANSIENT")), 8000),
        ),
      ]);
      const info = await Promise.race([
        v2.api.usage(options),
        new Promise((resolve) => setTimeout(() => resolve(null), 6000)),
      ]);
      return { ok: true, usage: normalizeUsage(info) };
    } catch (error) {
      const message = String(error?.message || "Connection test failed");
      throw new AppError(`Cloudinary credentials were rejected: ${message}`, 400, "AUTH_FAILED");
    }
  }

  const { bucket, region, endpoint, accessKeyId, secretAccessKey } = payload;
  if (!bucket || !accessKeyId || !secretAccessKey) {
    throw new AppError("bucket, accessKeyId and secretAccessKey are required", 400, "VALIDATION_ERROR");
  }
  if (provider !== "r2") {
    throw new AppError("Unsupported storage provider", 400, "VALIDATION_ERROR");
  }
  if (!endpoint) {
    throw new AppError("endpoint is required for Cloudflare R2 accounts", 400, "VALIDATION_ERROR");
  }
  const { r2HeadBucket } = await import("./r2Client.js");
  try {
    await Promise.race([
      r2HeadBucket({
        provider: "r2",
        bucket,
        region: region || "auto",
        endpoint,
        accessKeyId,
        secretAccessKey,
      }),
      new Promise((_, reject) =>
        setTimeout(() => reject(new AppError("Connection test timed out", 504, "TRANSIENT")), 8000),
      ),
    ]);
    return {
      ok: true,
      usage: {
        storageBytes: null,
        bandwidthBytes: null,
        transformations: null,
        credits: null,
        plan: "Cloudflare R2",
        fetchedAt: new Date(),
        error: null,
      },
    };
  } catch (error) {
    const message = String(error?.message || "Connection test failed");
    throw new AppError(`R2 credentials were rejected: ${message}`, 400, "AUTH_FAILED");
  }
}

function normalizeUsage(result) {
  if (!result) return null;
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

export async function createAccount(payload, { createdBy = null } = {}) {
  requireEncryption();
  const provider = payload.provider || "cloudinary";
  const label = String(payload.label || "").trim();
  let cloudName;
  let credentialFields;
  let tested;

  if (provider === "cloudinary") {
    cloudName = String(payload.cloudName || "").trim();
    const apiKey = String(payload.apiKey || "").trim();
    const apiSecret = String(payload.apiSecret || "").trim();
    if (!label || !cloudName || !apiKey || !apiSecret) {
      throw new AppError("label, cloudName, apiKey and apiSecret are required", 400, "VALIDATION_ERROR");
    }
    tested = await testCredentials({ provider: "cloudinary", cloudName, apiKey, apiSecret });
    // encryptSecret needs the account key as AAD; encryption happens after key generation.
    credentialFields = { apiKey, apiSecret };
  } else {
    const bucket = String(payload.bucket || "").trim();
    const region = String(payload.region || (provider === "r2" ? "auto" : "us-east-1")).trim();
    const endpoint = String(payload.endpoint || "").trim() || null;
    const publicBaseUrl = String(payload.publicBaseUrl || "").trim() || null;
    const accessKeyId = String(payload.accessKeyId || "").trim();
    const secretAccessKey = String(payload.secretAccessKey || "").trim();
    if (!label || !bucket || !accessKeyId || !secretAccessKey) {
      throw new AppError(
        "label, bucket, accessKeyId and secretAccessKey are required",
        400,
        "VALIDATION_ERROR",
      );
    }
    if (provider === "r2" && !endpoint) {
      throw new AppError("endpoint is required for Cloudflare R2 accounts", 400, "VALIDATION_ERROR");
    }
    cloudName =
      String(payload.cloudName || "").trim() ||
      `${provider}:${bucket}:${endpoint || region}`;
    tested = await testCredentials({
      provider,
      bucket,
      region,
      endpoint,
      accessKeyId,
      secretAccessKey,
    });
    credentialFields = {
      accessKeyId,
      secretAccessKey,
      accessKeyLast4: maskKey(accessKeyId),
      bucket,
      region,
      endpoint,
      publicBaseUrl,
    };
  }

  const duplicate = await StorageAccount.findOne({ cloudName });
  if (duplicate) {
    throw new AppError(`A storage account for ${cloudName} already exists`, 409, "DUPLICATE_ACCOUNT");
  }

  const key = `sa_${nanoid(12)}`;
  const account = await StorageAccount.create({
    key,
    label,
    source: "db",
    provider,
    cloudName,
    ...(provider === "cloudinary"
      ? {
          apiKeyEnc: encryptSecret(credentialFields.apiKey, key),
          apiSecretEnc: encryptSecret(credentialFields.apiSecret, key),
          apiKeyLast4: maskKey(credentialFields.apiKey),
        }
      : {
          bucket: credentialFields.bucket,
          region: credentialFields.region,
          endpoint: credentialFields.endpoint,
          publicBaseUrl: credentialFields.publicBaseUrl,
          accessKeyIdEnc: encryptSecret(credentialFields.accessKeyId, key),
          secretAccessKeyEnc: encryptSecret(credentialFields.secretAccessKey, key),
          accessKeyLast4: maskKey(credentialFields.accessKeyId),
        }),
    status: "active",
    priority: payload.priority ?? 100,
    weight: payload.weight ?? 1,
    capacityBytes: payload.capacityBytes ?? null,
    maxFileBytes: payload.maxFileBytes ?? null,
    usageSnapshot: tested.usage || {},
    health: { state: "ok", checkedAt: new Date(), lastError: null },
    createdBy,
  });

  return serializeAccount(account);
}

export async function updateAccount(key, patch) {
  const account = await getAccountOrThrow(key);
  const allowed = [
    "label",
    "capacityBytes",
    "maxFileBytes",
    "priority",
    "weight",
    "bucket",
    "region",
    "endpoint",
    "publicBaseUrl",
  ];
  for (const field of allowed) {
    if (patch[field] !== undefined) {
      account[field] =
        field === "publicBaseUrl" && !patch[field] ? null : patch[field];
    }
  }
  if (patch.status !== undefined) {
    await assertStatusChangeAllowed(account, patch.status);
    account.status = patch.status;
  }
  await account.save();
  invalidateCredentialCache(key);
  return serializeAccount(account);
}

export async function assertStatusChangeAllowed(account, nextStatus) {
  if (nextStatus === "disabled" && account.key === DEFAULT_KEY) {
    throw new AppError("The default env account cannot be disabled", 409, "ACCOUNT_PROTECTED");
  }

  if (nextStatus === "disabled" || nextStatus === "readonly" || nextStatus === "draining") {
    const others = await StorageAccount.countDocuments({
      key: { $ne: account.key },
      status: "active",
    });
    if (others === 0) {
      throw new AppError(
        "This is the last uploading-capable account. Add another active account first.",
        409,
        "LAST_ACTIVE_ACCOUNT",
      );
    }
  }

  if (nextStatus === "disabled") {
    const inUse =
      Number(account.assetCount || 0) +
      Number(account.archivedCount || 0) +
      Number(account.supersededCount || 0);
    if (inUse > 0) {
      throw new AppError(
        `This account still holds ${account.assetCount || 0} live, ${account.archivedCount || 0} deleted and ` +
          `${account.supersededCount || 0} superseded assets. Drain it first.`,
        409,
        "ACCOUNT_HAS_DATA",
        {
          counts: {
            live: account.assetCount || 0,
            archived: account.archivedCount || 0,
            superseded: account.supersededCount || 0,
          },
        },
      );
    }
  }
}

export async function retireAccount(key) {
  if (key === DEFAULT_KEY) {
    throw new AppError("The default env account can never be removed", 409, "ACCOUNT_PROTECTED");
  }
  const account = await getAccountOrThrow(key);
  await assertStatusChangeAllowed(account, "disabled");
  account.status = "disabled";
  account.apiKeyEnc = undefined;
  account.apiSecretEnc = undefined;
  account.accessKeyIdEnc = undefined;
  account.secretAccessKeyEnc = undefined;
  account.health = { state: "down", checkedAt: new Date(), lastError: "Account retired" };
  await account.save();
  invalidateCredentialCache(key);
  return serializeAccount(account);
}

export async function rotateCredentials(key, { apiKey, apiSecret, accessKeyId, secretAccessKey } = {}) {
  requireEncryption();
  const account = await getAccountOrThrow(key);
  if (account.source === "env") {
    throw new AppError(
      "The default account reads credentials from the environment. Update the env vars instead.",
      409,
      "ACCOUNT_PROTECTED",
    );
  }
  const provider = account.provider || "cloudinary";
  if (provider === "cloudinary") {
    if (!apiKey || !apiSecret) {
      throw new AppError("apiKey and apiSecret are required", 400, "VALIDATION_ERROR");
    }
    const tested = await testCredentials({
      provider: "cloudinary",
      cloudName: account.cloudName,
      apiKey,
      apiSecret,
    });
    account.apiKeyEnc = encryptSecret(apiKey, account.key);
    account.apiSecretEnc = encryptSecret(apiSecret, account.key);
    account.apiKeyLast4 = maskKey(apiKey);
    account.health = { state: "ok", checkedAt: new Date(), lastError: null };
    if (tested.usage) account.usageSnapshot = tested.usage;
  } else {
    if (!accessKeyId || !secretAccessKey) {
      throw new AppError("accessKeyId and secretAccessKey are required", 400, "VALIDATION_ERROR");
    }
    const tested = await testCredentials({
      provider,
      bucket: account.bucket,
      region: account.region,
      endpoint: account.endpoint,
      accessKeyId,
      secretAccessKey,
    });
    account.accessKeyIdEnc = encryptSecret(accessKeyId, account.key);
    account.secretAccessKeyEnc = encryptSecret(secretAccessKey, account.key);
    account.accessKeyLast4 = maskKey(accessKeyId);
    account.health = { state: "ok", checkedAt: new Date(), lastError: null };
    if (tested.usage) account.usageSnapshot = tested.usage;
  }
  await account.save();
  invalidateCredentialCache(key);
  return serializeAccount(account);
}

export async function refreshUsage(key) {
  const account = await getAccountOrThrow(key);
  try {
    const snapshot = await providerUsage(key);
    account.usageSnapshot = snapshot;
    account.health = { state: "ok", checkedAt: new Date(), lastError: null };
    await account.save();
  } catch (error) {
    account.usageSnapshot = {
      ...(account.usageSnapshot?.toObject?.() || account.usageSnapshot || {}),
      error: error.message,
    };
    account.health = {
      state: "degraded",
      checkedAt: new Date(),
      lastError: error.message,
    };
    await account.save();
    throw error;
  }
  return serializeAccount(account);
}

export async function testAccount(key) {
  await pingProvider(key);
  const account = await getAccountOrThrow(key);
  account.health = { state: "ok", checkedAt: new Date(), lastError: null };
  await account.save();
  return serializeAccount(account);
}

export async function adjustAccountCounters(key, increments) {
  if (!key) return;
  const update = {};
  for (const [field, value] of Object.entries(increments)) {
    if (typeof value === "number" && value !== 0) update[field] = value;
  }
  if (!Object.keys(update).length) return;
  await StorageAccount.updateOne({ key }, { $inc: update });
}

export { DEFAULT_KEY };
