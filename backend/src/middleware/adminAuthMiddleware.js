import { asyncHandler } from "../utils/asyncHandler.js";
import { AppError } from "../utils/errors.js";
import {
  assertAdminFeature,
  verifyAdminSession,
  verifyReauthToken,
} from "../services/adminAuthService.js";

function getAdminToken(req) {
  const header = req.headers.authorization || "";
  if (header.startsWith("Bearer ")) return header.slice(7).trim();
  const explicit = req.headers["x-admin-token"];
  return typeof explicit === "string" && explicit.trim() ? explicit.trim() : null;
}

export const requireAdmin = asyncHandler(async (req, res, next) => {
  assertAdminFeature();
  const token = getAdminToken(req);
  const { payload, session } = await verifyAdminSession(token);
  req.admin = { vaultId: payload.vaultId, session };
  req.vaultId = payload.vaultId;
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.set("Pragma", "no-cache");
  next();
});

/**
 * Step-up authentication for destructive admin actions. The client obtains a
 * short-lived reauth token by confirming the admin vault password again.
 */
export const requireAdminReauth = asyncHandler(async (req, _res, next) => {
  const token = req.headers["x-admin-reauth"];
  if (!req.admin) throw new AppError("Admin authentication required", 401, "ADMIN_AUTH_REQUIRED");
  await verifyReauthToken(typeof token === "string" ? token : null, req.admin.vaultId);
  next();
});
