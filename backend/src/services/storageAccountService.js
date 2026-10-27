import { nanoid } from "../utils/id.js";
import { env } from "../config/config.js";
import { StorageAccount } from "../models/StorageAccount.js";
import {
  encryptSecret,
  maskKey,
  requireEncryption,
} from "./cryptoService.js";
import {
  invalidateCredentialCache,
  ping,
  usage,
} from "./cloudinaryClient.js";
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
    cloudName: source.cloudName,
    apiKeyLast4: source.apiKeyLast4 || null,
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

export async function testCredentials({ cloudName, apiKey, apiSecret }) {
  // The client resolves credentials by account key, so validate the raw values
  // with a one-off object before anything is persisted.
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
  const cloudName = String(payload.cloudName || "").trim();
  const label = String(payload.label || "").trim() || cloudName;
  const apiKey = String(payload.apiKey || "").trim();
  const apiSecret = String(payload.apiSecret || "").trim();

  if (!cloudName || !apiKey || !apiSecret) {
    throw new AppError("label, cloudName, apiKey and apiSecret are required", 400, "VALIDATION_ERROR");
  }

  const duplicate = await StorageAccount.findOne({ cloudName });
  if (duplicate) {
    throw new AppError(`A storage account for ${cloudName} already exists`, 409, "DUPLICATE_ACCOUNT");
  }

  const tested = await testCredentials({ cloudName, apiKey, apiSecret });
  const key = `sa_${nanoid(12)}`;

  const account = await StorageAccount.create({
    key,
    label,
    source: "db",
    cloudName,
    apiKeyEnc: encryptSecret(apiKey, key),
    apiSecretEnc: encryptSecret(apiSecret, key),
    apiKeyLast4: maskKey(apiKey),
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
  const allowed = ["label", "capacityBytes", "maxFileBytes", "priority", "weight"];
  for (const field of allowed) {
    if (patch[field] !== undefined) account[field] = patch[field];
  }
  if (patch.status !== undefined) {
    await assertStatusChangeAllowed(account, patch.status);
    account.status = patch.status;
  }
  await account.save();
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
        `This account still holds ${account.assetCount || 0} live, ${account.archivedCount || 0} archived and ` +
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
  account.health = { state: "down", checkedAt: new Date(), lastError: "Account retired" };
  await account.save();
  invalidateCredentialCache(key);
  return serializeAccount(account);
}

export async function rotateCredentials(key, { apiKey, apiSecret }) {
  requireEncryption();
  const account = await getAccountOrThrow(key);
  if (account.source === "env") {
    throw new AppError(
      "The default account reads credentials from the environment. Update the env vars instead.",
      409,
      "ACCOUNT_PROTECTED",
    );
  }
  const tested = await testCredentials({
    cloudName: account.cloudName,
    apiKey,
    apiSecret,
  });
  account.apiKeyEnc = encryptSecret(apiKey, account.key);
  account.apiSecretEnc = encryptSecret(apiSecret, account.key);
  account.apiKeyLast4 = maskKey(apiKey);
  account.health = { state: "ok", checkedAt: new Date(), lastError: null };
  if (tested.usage) account.usageSnapshot = tested.usage;
  await account.save();
  invalidateCredentialCache(key);
  return serializeAccount(account);
}

export async function refreshUsage(key) {
  const account = await getAccountOrThrow(key);
  try {
    const snapshot = await usage(key);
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
  await ping(key);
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
