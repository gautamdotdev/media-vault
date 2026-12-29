import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { skipExemptVault } from "./rateLimiters.js";

const jsonMessage = (message) => ({ success: false, message });

/**
 * Per-vault limiter. Runs after `requireSession`, so the bucket is keyed by the
 * authenticated vault rather than by a shared IP (important behind NAT/proxies).
 */
export const vaultLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: (req) => req.rateLimitSettings?.limits?.vault ?? 120,
  skip: skipExemptVault,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => req.vaultId || ipKeyGenerator(req.ip),
  message: jsonMessage("Too many requests for this vault. Please slow down."),
});

export const uploadJobLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: (req) => req.rateLimitSettings?.limits?.uploadJob ?? 60,
  skip: skipExemptVault,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => req.vaultId || ipKeyGenerator(req.ip),
  message: jsonMessage("Too many upload requests. Please slow down."),
});

export const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: (req) => req.rateLimitSettings?.limits?.admin ?? 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: jsonMessage("Too many admin authentication attempts. Try again later."),
});
