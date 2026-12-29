import rateLimit from "express-rate-limit";
import { getStorageSettingsDoc } from "../services/storageRouter.js";

const jsonMessage = (message) => ({ success: false, message });

const DEFAULT_LIMITS = {
  general: 300,
  access: 10,
  sensitive: 30,
  vault: 120,
  uploadJob: 60,
  admin: 20,
};
const SETTINGS_CACHE_MS = 2000;
let cachedSettings = null;
let cachedAt = 0;
let settingsPromise = null;

async function loadRateLimitSettings() {
  if (cachedSettings && Date.now() - cachedAt < SETTINGS_CACHE_MS) return cachedSettings;
  if (!settingsPromise) {
    settingsPromise = getStorageSettingsDoc()
      .then((settings) => {
        cachedSettings = {
          limits: {
            ...DEFAULT_LIMITS,
            ...(settings.rateLimits?.toObject?.() || settings.rateLimits || {}),
          },
          exemptVaultIds: new Set(settings.rateLimitExemptVaultIds || []),
        };
        cachedAt = Date.now();
        return cachedSettings;
      })
      .finally(() => {
        settingsPromise = null;
      });
  }
  return settingsPromise;
}

export function invalidateRateLimitSettingsCache() {
  cachedAt = 0;
  cachedSettings = null;
}

export async function attachRateLimitSettings(req, _res, next) {
  try {
    req.rateLimitSettings = await loadRateLimitSettings();
    next();
  } catch (error) {
    next(error);
  }
}

function getLimit(name) {
  return (req) => req.rateLimitSettings?.limits?.[name] ?? DEFAULT_LIMITS[name];
}

export function skipExemptVault(req) {
  return Boolean(req.vaultId && req.rateLimitSettings?.exemptVaultIds?.has(req.vaultId));
}

export const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: getLimit("general"),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: jsonMessage("Too many requests. Please try again later."),
});

export const accessLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: getLimit("access"),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: jsonMessage("Too many unlock attempts. Please try again in 15 minutes."),
});

export const sensitiveLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: getLimit("sensitive"),
  skip: skipExemptVault,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: jsonMessage("Too many requests. Please slow down."),
});
