import { asyncHandler } from "../utils/asyncHandler.js";
import { verifyVaultToken } from "../utils/session.js";

function getBearerToken(req) {
  const header = req.headers.authorization || "";
  if (header.startsWith("Bearer ")) return header.slice(7).trim();
  return null;
}

function getExpectedVaultId(req) {
  return req.params?.vaultId || req.body?.vaultId || req.query?.vaultId || null;
}

export const requireSession = asyncHandler(async (req, _res, next) => {
  const token = getBearerToken(req);
  if (!token) {
    const error = new Error("Authentication required");
    error.statusCode = 401;
    throw error;
  }

  const payload = await verifyVaultToken(token, "session");
  const expectedVaultId = getExpectedVaultId(req);

  if (expectedVaultId && expectedVaultId !== payload.vaultId) {
    const error = new Error("This session cannot access that vault");
    error.statusCode = 403;
    throw error;
  }

  req.auth = payload;
  req.vaultId = payload.vaultId;
  next();
});

export const requirePendingBiometric = asyncHandler(async (req, _res, next) => {
  const token = getBearerToken(req);
  if (!token) {
    const error = new Error("Password verification required");
    error.statusCode = 401;
    throw error;
  }

  const payload = await verifyVaultToken(token, "pending-biometric");
  const expectedVaultId = getExpectedVaultId(req);

  if (expectedVaultId && expectedVaultId !== payload.vaultId) {
    const error = new Error("This challenge belongs to another vault");
    error.statusCode = 403;
    throw error;
  }

  req.auth = payload;
  req.vaultId = payload.vaultId;
  next();
});

/**
 * Upload endpoints derive the vault from the (server-generated) public_id when
 * no vaultId is present in the body.
 */
export const requireSessionForUpload = asyncHandler(async (req, _res, next) => {
  const token = getBearerToken(req);
  if (!token) {
    const error = new Error("Authentication required");
    error.statusCode = 401;
    throw error;
  }

  const payload = await verifyVaultToken(token, "session");
  const publicId =
    req.body?.publicId || req.body?.public_id || req.params?.publicId || "";
  const publicIdVaultId = /^media-vault\/([^/]+)\//.exec(publicId)?.[1];
  const expectedVaultId = getExpectedVaultId(req) || publicIdVaultId;

  if (expectedVaultId && expectedVaultId !== payload.vaultId) {
    const error = new Error("This session cannot access that asset");
    error.statusCode = 403;
    throw error;
  }

  req.auth = payload;
  req.vaultId = payload.vaultId;
  next();
});
