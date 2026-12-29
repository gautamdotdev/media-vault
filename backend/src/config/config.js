import dotenv from "dotenv";

dotenv.config();

// Configuration problems are collected instead of thrown at import time.
//
// On Vercel an exception during module evaluation kills the whole function, so
// every request (even OPTIONS preflights) is answered by Vercel's plain-text
// "FUNCTION_INVOCATION_FAILED" page. That page has no CORS headers, which the
// browser reports as a confusing CORS error. By recording the problems and
// surfacing them from a middleware we keep CORS working and return a readable,
// JSON error that says exactly which variable is missing.
const configProblems = [];

const requiredKeys = [
  "MONGO_URI",
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
];

const missing = requiredKeys.filter((key) => !process.env[key]);
if (missing.length > 0) {
  configProblems.push(
    `Missing required environment variable(s): ${missing.join(", ")}. ` +
      `Set them in Vercel Project Settings > Environment Variables (Production enabled).`,
  );
}

const isProduction = process.env.NODE_ENV === "production";

const numberFromEnv = (name, fallback) => {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
};

const booleanFromEnv = (name, fallback = false) => {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  return ["1", "true", "yes", "on"].includes(String(raw).toLowerCase());
};

const UPLOAD_FILE_HARD_MAX_BYTES = 5 * 1024 * 1024 * 1024;
const vpsEnabled = booleanFromEnv("VPS", false);
const configuredUploadMaxBytes = numberFromEnv(
  "MAX_UPLOAD_FILE_BYTES",
  vpsEnabled ? UPLOAD_FILE_HARD_MAX_BYTES : 500 * 1024 * 1024,
);

const adminVaultIds = String(process.env.ADMIN_VAULT_IDS || "")
  .split(",")
  .map((id) => id.trim())
  .filter(Boolean);
const sessionSecret =
  process.env.SESSION_SECRET ||
  (isProduction ? null : "dev-only-insecure-session-secret-change-me");

if (!sessionSecret) {
  configProblems.push(
    "Missing required environment variable: SESSION_SECRET. " +
      "Generate one with `openssl rand -base64 48` and set it in your deployment.",
  );
}

const configuredBcryptCost = Number(process.env.BCRYPT_COST || 12);
const bcryptCostIsValid =
  Number.isInteger(configuredBcryptCost) &&
  configuredBcryptCost >= 10 &&
  configuredBcryptCost <= 15;

if (!bcryptCostIsValid) {
  configProblems.push("BCRYPT_COST must be an integer between 10 and 15");
}

export const env = {
  nodeEnv: process.env.NODE_ENV || "development",
  isProduction,
  vpsEnabled,
  maxUploadFileBytes: Math.min(
    UPLOAD_FILE_HARD_MAX_BYTES,
    Math.max(1, configuredUploadMaxBytes),
  ),
  port: Number(process.env.PORT || 5000),
  mongoUri: process.env.MONGO_URI,
  cloudinaryCloudName: process.env.CLOUDINARY_CLOUD_NAME,
  cloudinaryApiKey: process.env.CLOUDINARY_API_KEY,
  cloudinaryApiSecret: process.env.CLOUDINARY_API_SECRET,
  frontendUrl: process.env.FRONTEND_URL || "http://localhost:5173",
  // SMTPLite (email recovery). Single outgoing email channel over HTTP.
  smtpliteApiKey: process.env.SMTPLITE_API_KEY || process.env.NC_SMTPLITE_API_KEY || null,
  smtpliteBaseUrl: (
    process.env.SMTPLITE_BASE_URL ||
    process.env.NC_SMTPLITE_BASE_URL ||
    "https://smtplite-api.tail69e379.ts.net"
  ).replace(/\/+$/, ""),
  smtpliteFrom:
    process.env.SMTPLITE_FROM ||
    process.env.NC_SMTPLITE_FROM ||
    "alphaxmg@gmail.com",
  publicUrl:
    process.env.PUBLIC_URL ||
    process.env.NC_PUBLIC_URL ||
    process.env.FRONTEND_URL ||
    "http://localhost:5173",
  recoveryCodeTtlMinutes: Math.max(5, numberFromEnv("RECOVERY_CODE_TTL_MINUTES", 30)),
  trashRetentionDays: Math.max(1, numberFromEnv("TRASH_RETENTION_DAYS", 30)),
  sessionSecret,
  bcryptCost: bcryptCostIsValid ? configuredBcryptCost : 12,
  webauthnRpId: process.env.WEBAUTHN_RP_ID || "localhost",
  webauthnRpName: process.env.WEBAUTHN_RP_NAME || "Media Vault",

  // ---- Optional v2 configuration (never required) ----
  adminVaultIds,
  adminRequireBiometric: booleanFromEnv("ADMIN_REQUIRE_BIOMETRIC", false),
  adminSessionIdleMinutes: Math.max(1, numberFromEnv("ADMIN_SESSION_IDLE_MINUTES", 20)),
  adminSessionMaxHours: Math.max(1, numberFromEnv("ADMIN_SESSION_MAX_HOURS", 8)),
  storageEncryptionKey: process.env.STORAGE_ENCRYPTION_KEY || null,
  storageEncryptionKeyPrevious: process.env.STORAGE_ENCRYPTION_KEY_PREVIOUS || null,
  archiveAccessMaxDays: Math.max(1, numberFromEnv("ARCHIVE_ACCESS_MAX_DAYS", 365)),
  archiveUrlTtlSeconds: Math.max(30, numberFromEnv("ARCHIVE_URL_TTL_SECONDS", 600)),
  uploadJobTtlHours: Math.max(1, numberFromEnv("UPLOAD_JOB_TTL_HOURS", 168)),
  cronSecret: process.env.CRON_SECRET || null,
  enableInternalSweeper: booleanFromEnv("ENABLE_INTERNAL_SWEEPER", false),
  mongoStorageLimitBytes: numberFromEnv("MONGO_STORAGE_LIMIT_BYTES", null),
  isVercel: process.env.VERCEL === "1" || Boolean(process.env.VERCEL),
};

export const features = {
  uploadJobs: booleanFromEnv("FEATURE_UPLOAD_JOBS", true),
  archive: booleanFromEnv("FEATURE_ARCHIVE", true),
  // Admins are authorized per vault (env list or Vault.isAdmin), so the
  // feature itself no longer depends on ADMIN_VAULT_IDS being populated.
  admin: booleanFromEnv("FEATURE_ADMIN", true),
};

export const isConfigValid = configProblems.length === 0;

// Names/instructions only — never the values themselves.
export const getConfigProblems = () => [...configProblems];

if (!isConfigValid) {
  console.error(
    `\x1b[31m[Config]\x1b[0m Backend is misconfigured and will reject API requests:\n` +
      configProblems.map((problem) => `  - ${problem}`).join("\n"),
  );
}
