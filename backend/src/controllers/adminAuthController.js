import { asyncHandler } from "../utils/asyncHandler.js";
import { AppError } from "../utils/errors.js";
import { getClientIp } from "../utils/requestContext.js";
import { features } from "../config/config.js";
import { Vault } from "../models/Vault.js";
import { hashPassword, verifyPassword } from "../utils/password.js";
import {
  assertAdminFeature,
  assertAdminVault,
  createAdminSession,
  createReauthToken,
  getAdminVault,
  refreshAdminSession,
  revokeAdminSession,
  REAUTH_TTL_SECONDS,
} from "../services/adminAuthService.js";
import { recordAdminAudit } from "../services/adminAuditService.js";

export const login = asyncHandler(async (req, res) => {
  assertAdminFeature();
  const { vaultId, password } = req.body;
  await assertAdminVault(vaultId);

  const vault = await getAdminVault(vaultId);
  const { valid, needsRehash } = await verifyPassword(password, vault.password);

  if (!valid) {
    await recordAdminAudit(req, {
      action: "admin_login_failed",
      target: { type: "vault", id: vaultId },
      details: { reason: "invalid-password" },
    });
    throw new AppError("Incorrect admin vault ID or password", 401, "INVALID_CREDENTIALS");
  }

  if (needsRehash) {
    vault.password = await hashPassword(password);
    await vault.save();
  }

  const session = await createAdminSession(vault, {
    ip: getClientIp(req),
    userAgent: req.headers["user-agent"] || null,
  });
  req.admin = { vaultId: vault.vaultId };

  await recordAdminAudit(req, {
    action: "admin_login",
    target: { type: "vault", id: vaultId },
    details: { sessionIdleMinutes: session.idleMinutes, sessionMaxHours: session.maxHours },
  });

  res.json({
    success: true,
    ...session,
    reauthTtlSeconds: REAUTH_TTL_SECONDS,
    destructiveActionsRequireReauth: true,
  });
});

export const loginFromVaultSession = asyncHandler(async (req, res) => {
  assertAdminFeature();
  await assertAdminVault(req.vaultId);

  const vault = await getAdminVault(req.vaultId);
  const session = await createAdminSession(vault, {
    ip: getClientIp(req),
    userAgent: req.headers["user-agent"] || null,
  });
  req.admin = { vaultId: vault.vaultId };

  await recordAdminAudit(req, {
    action: "admin_login_from_vault_session",
    target: { type: "vault", id: vault.vaultId },
    details: { sessionIdleMinutes: session.idleMinutes, sessionMaxHours: session.maxHours },
  });

  res.json({
    success: true,
    ...session,
    reauthTtlSeconds: REAUTH_TTL_SECONDS,
    destructiveActionsRequireReauth: true,
  });
});

export const reauth = asyncHandler(async (req, res) => {
  const vault = await getAdminVault(req.admin.vaultId);
  const { valid } = await verifyPassword(req.body.password, vault.password);
  if (!valid) {
    await recordAdminAudit(req, {
      action: "admin_reauth_failed",
      target: { type: "vault", id: vault.vaultId },
      details: { reason: "invalid-password" },
    });
    throw new AppError("Incorrect password", 401, "INVALID_CREDENTIALS");
  }

  const reauthToken = await createReauthToken(vault.vaultId);
  await recordAdminAudit(req, {
    action: "admin_reauth",
    target: { type: "vault", id: vault.vaultId },
  });
  res.json({ success: true, reauthToken, expiresInSeconds: REAUTH_TTL_SECONDS });
});

export const refresh = asyncHandler(async (req, res) => {
  const rotated = await refreshAdminSession(req.admin.session, {
    ip: getClientIp(req),
    userAgent: req.headers["user-agent"] || null,
  });
  res.json({ success: true, ...rotated });
});

export const logout = asyncHandler(async (req, res) => {
  await revokeAdminSession(req.admin.session);
  await recordAdminAudit(req, { action: "admin_logout" });
  res.json({ success: true });
});

export const me = asyncHandler(async (req, res) => {
  const vault = await getAdminVault(req.admin.vaultId);
  res.json({
    success: true,
    admin: { vaultId: vault.vaultId, name: vault.name },
    session: {
      idleExpiresAt: req.admin.session.idleExpiresAt,
      absoluteExpiresAt: req.admin.session.absoluteExpiresAt,
      lastSeenAt: req.admin.session.lastSeenAt,
    },
    features,
  });
});
