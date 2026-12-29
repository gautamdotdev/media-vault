import { Vault } from "../models/Vault.js";
import { ActivityLog } from "../models/ActivityLog.js";
import { BiometricCredential } from "../models/BiometricCredential.js";
import { UploadJob } from "../models/UploadJob.js";
import {
  listTrash,
  permanentlyDeleteMedia,
  restoreTrash,
  trashMedia,
} from "../services/trashService.js";
import { destroyVaultInternal } from "../services/vaultDestructionService.js";
import { isEmailConfigured, sendRecoveryCodeEmail } from "../services/emailService.js";
import { env } from "../config/config.js";
import { adjustAccountCounters } from "../services/storageAccountService.js";
import { nanoid } from "../utils/id.js";
import {
  escapeRegex,
  normalizeActivityLog,
  recordActivity,
} from "../utils/activityLog.js";
import { buildRequestContext } from "../utils/requestContext.js";
import {
  makeVaultId,
  normalizeVault,
  toVaultMap,
  makeShareCode,
  normalizeSharedVault,
  findActiveVault,
  activeVaultExists,
  mediaToClient,
} from "../utils/vault.js";
import { AppError } from "../utils/errors.js";
import { parseSizeToBytes } from "../utils/id.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { createVaultToken } from "../utils/session.js";
import {
  generateRecoveryCodes,
  hashPassword,
  hashRecoveryCode,
  verifyPassword,
} from "../utils/password.js";
import crypto from "crypto";

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const BIOMETRIC_SETUP_MS = 15 * 60 * 1000;
// Collapse repeat public-link opens from the same IP into one audit entry.
const SHARE_VIEW_DEDUPE_MS = 10 * 60 * 1000;

function isLocked(vault) {
  const lockedUntil = vault.security?.lockedUntil;
  return Boolean(lockedUntil && new Date(lockedUntil).getTime() > Date.now());
}

async function registerFailedAttempt(vault) {
  const security = vault.security || {};
  security.failedAttempts = (security.failedAttempts || 0) + 1;
  if (security.failedAttempts >= MAX_FAILED_ATTEMPTS) {
    security.lockedUntil = new Date(Date.now() + LOCKOUT_MS);
    security.failedAttempts = 0;
  }
  vault.security = security;
  await vault.save();
}

async function issueSession(vault, amr = ["pwd"]) {
  return createVaultToken(vault.vaultId, { purpose: "session", amr });
}

// @desc    Get health status
// @route   GET /api/health
export const getHealth = asyncHandler(async (_req, res) => {
  res.json({ success: true, message: "Vault API is running" });
});

// @desc    Get multiple vaults by IDs
// @route   GET /api/vaults?ids=id1,id2
export const getVaults = asyncHandler(async (req, res) => {
  const rawIds = typeof (req.validatedQuery?.ids ?? req.query.ids) === "string"
    ? (req.validatedQuery?.ids ?? req.query.ids)
    : "";
  const ids = rawIds
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);

  if (!ids.length) {
    return res.json({ success: true, vaults: {} });
  }

  // A session only authorises its own vault. Multi-vault clients call this once
  // per authenticated vault, so intersect the requested IDs with req.vaultId.
  if (!ids.includes(req.vaultId)) {
    return res.json({ success: true, vaults: {} });
  }

  const vaults = await Vault.find({ vaultId: req.vaultId, destroyedAt: null });
  res.json({
    success: true,
    vaults: toVaultMap(vaults.map(normalizeVault)),
  });
});

// @desc    Create a new vault
// @route   POST /api/vaults
export const createVault = asyncHandler(async (req, res) => {
  const { name, password, description = "", biometricRequired = false, recoveryEmail = null } = req.body;

  if (!name || !password) {
    res.status(400);
    throw new Error("Name and password are required");
  }

  let vaultId = makeVaultId();
  // Ensure uniqueness
  while (await Vault.exists({ vaultId })) {
    vaultId = makeVaultId();
  }

  const passwordHash = await hashPassword(password);
  const recoveryCodes = biometricRequired ? generateRecoveryCodes(8) : [];
  const recoveryCodeHashes = await Promise.all(recoveryCodes.map(hashRecoveryCode));

  const vault = await Vault.create({
    vaultId,
    name: String(name).trim(),
    description: String(description).trim(),
    password: passwordHash,
    themeColor: "#ffffff",
    media: [],
    recoveryEmail: recoveryEmail ? String(recoveryEmail).trim().toLowerCase() : null,
    status: biometricRequired ? "pending" : "active",
    pendingExpiresAt: biometricRequired ? new Date(Date.now() + BIOMETRIC_SETUP_MS) : null,
    security: {
      biometricRequired: Boolean(biometricRequired),
      webauthnUserId: biometricRequired
        ? crypto.randomBytes(32).toString("base64url")
        : null,
      recoveryCodeHashes,
      failedAttempts: 0,
      lockedUntil: null,
    },
  });

  const session = await issueSession(vault);

  await recordActivity(req, {
    vaultId: vault.vaultId,
    action: "vault_created",
    category: "vault",
    severity: "success",
    status: "success",
    summary: "Vault created",
    details: {
      biometricRequired: Boolean(biometricRequired),
      status: vault.status,
    },
  });

  res.status(201).json({
    success: true,
    vault: normalizeVault(vault),
    token: session.token,
    expiresAt: session.expiresAt,
    setupRequired: Boolean(biometricRequired),
    recoveryCodes,
  });
});

// @desc    Access a vault with ID and password
// @route   POST /api/vaults/access
export const accessVault = asyncHandler(async (req, res) => {
  const { vaultId, password } = req.body;

  if (!vaultId || !password) {
    res.status(400);
    throw new Error("Vault ID and password are required");
  }

  const vault = await findActiveVault(vaultId);
  if (!vault) {
    res.status(401);
    throw new Error("Incorrect Vault ID or password");
  }

  if (isLocked(vault)) {
    await recordActivity(req, {
      vaultId: vault.vaultId,
      action: "login_blocked",
      category: "security",
      severity: "warning",
      status: "warning",
      summary: "Unlock blocked — vault is temporarily locked",
      details: { retryAt: new Date(vault.security.lockedUntil).toISOString() },
    });
    res.status(423);
    const retryAt = new Date(vault.security.lockedUntil).toISOString();
    throw new Error(`Too many failed attempts. Try again after ${retryAt}.`);
  }

  const { valid, needsRehash } = await verifyPassword(password, vault.password);
  if (!valid) {
    await registerFailedAttempt(vault);
    await recordActivity(req, {
      vaultId: vault.vaultId,
      action: "login_failed",
      category: "security",
      severity: "critical",
      status: "failed",
      summary: "Unlock failed — incorrect password",
      actor: { type: "unknown", name: "Unknown visitor" },
      details: {
        reason: "invalid-password",
        failedAttempts: vault.security?.failedAttempts ?? 0,
        lockedUntil: vault.security?.lockedUntil || null,
      },
    });
    res.status(401);
    throw new Error("Incorrect Vault ID or password");
  }

  if (needsRehash) {
    vault.password = await hashPassword(password);
  }

  if (vault.security?.failedAttempts) vault.security.failedAttempts = 0;
  if (vault.security?.lockedUntil) vault.security.lockedUntil = null;
  await vault.save();

  let biometricRequired = Boolean(vault.security?.biometricRequired);

  // A setup window that expired must not strand the vault. Turn biometrics off
  // so the owner can still get in with their password.
  if (
    biometricRequired &&
    vault.status === "pending" &&
    vault.pendingExpiresAt &&
    new Date(vault.pendingExpiresAt).getTime() <= Date.now()
  ) {
    biometricRequired = false;
    vault.security.biometricRequired = false;
    vault.security.recoveryCodeHashes = [];
    vault.status = "active";
    vault.pendingExpiresAt = null;
    await vault.save();
  }

  // If the last registered device was removed, fall back to password-only.
  if (biometricRequired && vault.status === "active") {
    const credentialCount = await BiometricCredential.countDocuments({
      vaultId: vault.vaultId,
    });
    if (credentialCount === 0) {
      biometricRequired = false;
      vault.security.biometricRequired = false;
      await vault.save();
    }
  }

  // Phase 1 of a biometric unlock: the password is correct, but a WebAuthn
  // assertion is still required. The pending token can only request/complete
  // one authentication ceremony.
  if (biometricRequired && vault.status === "active") {
    const pending = await createVaultToken(vault.vaultId, {
      purpose: "pending-biometric",
      ttl: "5m",
      amr: ["pwd"],
    });
    await recordActivity(req, {
      vaultId: vault.vaultId,
      action: "login_challenge",
      category: "security",
      severity: "info",
      status: "success",
      summary: "Password verified — biometric confirmation requested",
      details: { method: "password + webauthn" },
    });
    return res.json({
      success: true,
      biometricRequired: true,
      vaultId: vault.vaultId,
      pendingToken: pending.token,
      expiresAt: pending.expiresAt,
    });
  }

  const session = await issueSession(vault);

  await recordActivity(req, {
    vaultId: vault.vaultId,
    action: "login_success",
    category: "security",
    severity: "success",
    status: "success",
    summary: "Vault unlocked with password",
    details: { method: "password" },
  });

  res.json({
    success: true,
    vault: normalizeVault(vault),
    token: session.token,
    expiresAt: session.expiresAt,
    setupRequired: biometricRequired && vault.status === "pending",
  });
});

// @desc    Get the current vault for a valid session token
// @route   GET /api/vaults/:vaultId
export const getVaultBySession = asyncHandler(async (req, res) => {
  const vault = await findActiveVault(req.vaultId);
  if (!vault) {
    res.status(404);
    throw new Error("Vault not found");
  }
  res.json({ success: true, vault: normalizeVault(vault) });
});

// @desc    Get vault media with pagination
// @route   GET /api/vaults/:vaultId/media
export const getVaultMedia = asyncHandler(async (req, res) => {
  const { vaultId } = req.params;
  const query = req.validatedQuery ?? req.query;
  const page = parseInt(query.page) || 1;
  const limit = parseInt(query.limit) || 20;
  const filter = query.filter || 'all';
  const sort = query.sort || 'newest';
  const search = query.search || '';

  const vault = await findActiveVault(vaultId);
  if (!vault) {
    res.status(404);
    throw new Error("Vault not found");
  }

  let media = vault.media.filter((m) => !m.trashedAt);

  // Apply filter
  if (filter === 'images') media = media.filter(m => m.type === 'image');
  else if (filter === 'videos') media = media.filter(m => m.type === 'video');
  else if (filter === 'starred') media = media.filter(m => m.starred);

  // Apply search
  if (search) {
    const q = search.toLowerCase();
    media = media.filter(m => m.name.toLowerCase().includes(q));
  }

  // Apply sort
  switch (sort) {
    case 'newest':
      media.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      break;
    case 'oldest':
      media.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
      break;
    case 'name':
      media.sort((a, b) => a.name.localeCompare(b.name));
      break;
    case 'size':
      media.sort((a, b) => parseFloat(b.size) - parseFloat(a.size));
      break;
  }

  const total = media.length;
  const totalPages = Math.ceil(total / limit);
  const start = (page - 1) * limit;
  const paginatedMedia = media.slice(start, start + limit);

  res.json({
    success: true,
    media: paginatedMedia.map(mediaToClient),
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasMore: page < totalPages,
    },
  });
});

// @desc    Get vault media for shared vault with pagination
// @route   GET /api/public/vault/:shareCode/media
export const getSharedVaultMedia = asyncHandler(async (req, res) => {
  const { shareCode } = req.params;
  const query = req.validatedQuery ?? req.query;
  const page = parseInt(query.page) || 1;
  const limit = parseInt(query.limit) || 20;
  const filter = query.filter || 'all';
  const search = query.search || '';

  const vault = await Vault.findOne({ shareCode, shareEnabled: true, destroyedAt: null });

  if (!vault) {
    res.status(404);
    throw new Error("Shared vault not found or link expired");
  }

  let media = vault.media.filter((m) => !m.trashedAt);

  // If share type is 'selected', only show media in sharedIds
  if (vault.shareConfig?.type === 'selected' && Array.isArray(vault.shareConfig.sharedIds)) {
    const sharedIdsSet = new Set(vault.shareConfig.sharedIds.map(id => id.toString()));
    media = media.filter(m => sharedIdsSet.has(m._id.toString()));
  }

  if (filter === 'images') media = media.filter(m => m.type === 'image');
  else if (filter === 'videos') media = media.filter(m => m.type === 'video');
  else if (filter === 'starred') media = media.filter(m => m.starred);

  if (search) {
    const q = search.toLowerCase();
    media = media.filter(m => m.name.toLowerCase().includes(q));
  }

  const total = media.length;
  const totalPages = Math.ceil(total / limit);
  const start = (page - 1) * limit;
  const paginatedMedia = media.slice(start, start + limit);

  res.json({
    success: true,
    media: paginatedMedia.map((item) => {
      const media = mediaToClient(item);
      delete media.sizeBytes;
      return media;
    }),
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasMore: page < totalPages,
    },
  });
});

// @desc    Update vault details
// @route   PUT /api/vaults/:vaultId
export const updateVault = asyncHandler(async (req, res) => {
  const { vaultId } = req.params;
  const { name, description, password, themeColor, media, recoveryEmail } = req.body;

  const vault = await findActiveVault(vaultId);
  if (!vault) {
    res.status(404);
    throw new Error("Vault not found");
  }

  const changedFields = [];
  if (name !== undefined) {
    const nextName = String(name).trim();
    if (nextName !== vault.name) changedFields.push("name");
    vault.name = nextName;
  }
  if (description !== undefined) {
    const nextDescription = String(description).trim();
    if (nextDescription !== (vault.description || "")) changedFields.push("description");
    vault.description = nextDescription;
  }
  if (password !== undefined) {
    changedFields.push("password");
    vault.password = await hashPassword(password);
  }
  if (themeColor !== undefined) {
    if (themeColor !== vault.themeColor) changedFields.push("themeColor");
    vault.themeColor = themeColor;
  }
  if (recoveryEmail !== undefined) {
    const nextEmail = recoveryEmail ? String(recoveryEmail).trim().toLowerCase() : null;
    if (nextEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
      res.status(400);
      throw new Error("Enter a valid recovery email address");
    }
    if (nextEmail !== (vault.recoveryEmail || null)) {
      changedFields.push("recoveryEmail");
      vault.recoveryEmail = nextEmail;
      vault.recoveryTokenHash = null;
      vault.recoveryTokenExpiresAt = null;
    }
  }

  if (Array.isArray(media)) {
    const newMediaIds = new Set(media.map((m) => m.id));
    const existingById = new Map(vault.media.map((item) => [item._id.toString(), item]));
    vault.media = media.map((m) => {
      const existing = m.id ? existingById.get(String(m.id)) : null;
      return {
        _id: m.id,
        type: m.type,
        name: m.name,
        size: m.size,
        sizeBytes:
          existing?.sizeBytes ?? parseSizeToBytes(m.size) ?? null,
        date: m.date,
        starred: m.starred,
        url: m.url,
        duration: m.duration,
        cloudinaryPublicId: m.cloudinaryPublicId ?? existing?.cloudinaryPublicId ?? null,
        storageAccountKey: existing?.storageAccountKey || "default",
        resourceType: existing?.resourceType || m.type,
        format: existing?.format || null,
        width: existing?.width ?? null,
        height: existing?.height ?? null,
        uploadJobId: existing?.uploadJobId || null,
        migratedFrom: existing?.migratedFrom || null,
        folderId: m.folderId ?? existing?.folderId ?? null,
        replicas: existing?.replicas || [],
        trashedAt: existing?.trashedAt || null,
        trashExpiresAt: existing?.trashExpiresAt || null,
        trashPreviousFolderId: existing?.trashPreviousFolderId || null,
      };
    });

    // Prune sharedIds if in 'selected' mode
    if (vault.shareConfig?.type === 'selected' && Array.isArray(vault.shareConfig.sharedIds)) {
      vault.shareConfig.sharedIds = vault.shareConfig.sharedIds.filter(id => newMediaIds.has(id));
    }
  }

  await vault.save();

  if (changedFields.length > 0) {
    await recordActivity(req, {
      vaultId: vault.vaultId,
      action: changedFields.includes("password") ? "password_changed" : "settings_updated",
      category: changedFields.includes("password") ? "security" : "settings",
      severity: changedFields.includes("password") ? "warning" : "info",
      status: "success",
      summary: changedFields.includes("password")
        ? "Vault password changed"
        : "Vault settings updated",
      details: { fields: changedFields },
    });
  }

  res.json({
    success: true,
    vault: normalizeVault(vault),
  });
});
// @desc    Upload media to a vault (direct Cloudinary upload)
// @route   POST /api/vaults/:vaultId/media
export const uploadMedia = asyncHandler(async (req, res) => {
  const { vaultId } = req.params;
  const { media } = req.body;

  const vault = await findActiveVault(vaultId);
  if (!vault) {
    res.status(404);
    throw new Error("Vault not found");
  }

  if (!media || !Array.isArray(media) || !media.length) {
    res.status(400);
    throw new Error("No media data provided");
  }
  const folderIds = new Set((vault.folders || []).map((folder) => folder.folderId));
  if (media.some((item) => item.folderId && !folderIds.has(item.folderId))) {
    throw new AppError("Folder not found", 404, "FOLDER_NOT_FOUND");
  }

  // Resolve the storage account bound to each uploaded public id. Jobs created
  // by the v2 pipeline record it; stale clients fall back to `default`.
  const publicIds = media
    .map((m) => m.cloudinaryPublicId || m.public_id)
    .filter(Boolean);
  const jobMap = new Map();
  if (publicIds.length) {
    const jobs = await UploadJob.find({ publicId: { $in: publicIds } })
      .select("publicId storageAccountKey uploadJobId")
      .lean();
    jobs.forEach((job) => jobMap.set(job.publicId, job));
  }

  // Build clean subdocuments for Mongoose.
  // ⚠️  Do NOT set _id manually — Mongoose mediaSchema uses ObjectId for _id.
  //     Passing a UUID string causes a CastError. Let Mongoose auto-generate it.
  const validMedia = media.map((m) => {
    const publicId = m.cloudinaryPublicId || m.public_id || null;
    const job = publicId ? jobMap.get(publicId) : null;
    const sizeBytes = Number(m.sizeBytes) || parseSizeToBytes(m.size) || null;
    return {
      type: m.type,
      name: m.name,
      size: m.size,
      sizeBytes,
      date: m.date || new Date().toISOString(),
      starred: false,
      url: m.url,
      // frontend sends cloudinaryPublicId (not public_id) after Cloudinary direct upload
      cloudinaryPublicId: publicId,
      storageAccountKey: job?.storageAccountKey || "default",
      resourceType: m.resourceType || m.type,
      format: m.format || null,
      width: m.width ?? null,
      height: m.height ?? null,
      uploadJobId: job?.uploadJobId || null,
      folderId: m.folderId || null,
      // Only set duration if it has a real value; undefined would coerce oddly on String type
      ...(m.duration != null ? { duration: String(m.duration) } : {}),
    };
  });

  // Idempotent metadata save: retries (and duplicate chunk completions) must not
  // append the same Cloudinary asset twice.
  const existingPublicIds = new Set(
    vault.media.map((m) => m.cloudinaryPublicId).filter(Boolean),
  );
  const newMedia = validMedia.filter(
    (m) => !m.cloudinaryPublicId || !existingPublicIds.has(m.cloudinaryPublicId),
  );

  if (!newMedia.length) {
    return res.json({ success: true, vault: normalizeVault(vault), deduplicated: true });
  }

  // Atomic prepend
  const updated = await Vault.findOneAndUpdate(
    { vaultId },
    { $push: { media: { $each: newMedia, $position: 0 } } },
    { new: true },
  );

  if (!updated) {
    res.status(404);
    throw new Error("Vault not found after media update");
  }

  const perAccount = new Map();
  for (const item of newMedia) {
    const key = item.storageAccountKey || "default";
    const current = perAccount.get(key) || { bytes: 0, count: 0 };
    current.bytes += Number(item.sizeBytes) || 0;
    current.count += 1;
    perAccount.set(key, current);
  }
  await Promise.all(
    [...perAccount.entries()].map(([key, value]) =>
      adjustAccountCounters(key, { trackedBytes: value.bytes, assetCount: value.count }),
    ),
  );

  await recordActivity(req, {
    vaultId: updated.vaultId,
    action: "media_uploaded",
    category: "media",
    severity: "info",
    status: "success",
    summary: `${newMedia.length} item${newMedia.length === 1 ? "" : "s"} uploaded`,
    details: {
      count: newMedia.length,
      items: newMedia.slice(0, 10).map((m) => m.name),
    },
  });

  res.json({
    success: true,
    vault: normalizeVault(updated),
  });
});

// @desc    Toggle star on media item
// @route   PATCH /api/vaults/:vaultId/media/:mediaId/star
export const toggleStar = asyncHandler(async (req, res) => {
  const { vaultId, mediaId } = req.params;
  const vault = await findActiveVault(vaultId);
  if (!vault) {
    res.status(404);
    throw new Error("Vault not found");
  }

  const mediaItem = vault.media.id(mediaId);
  if (!mediaItem) {
    res.status(404);
    throw new Error("Media not found");
  }

  mediaItem.starred = !mediaItem.starred;
  await vault.save();

  res.json({
    success: true,
    vault: normalizeVault(vault),
  });
});

// @desc    Move specific media items to Trash (30-day retention)
// @route   DELETE /api/vaults/:vaultId/media
export const deleteMedia = asyncHandler(async (req, res) => {
  const { vaultId } = req.params;
  const { ids = [] } = req.body;

  const vault = await findActiveVault(vaultId);
  if (!vault) {
    res.status(404);
    throw new Error("Vault not found");
  }

  await trashMedia({ vault, ids, via: "user_delete", req });
  const updated = await findActiveVault(vaultId);

  res.json({
    success: true,
    vault: normalizeVault(updated || vault),
  });
});

// @desc    Move all active media in a vault to Trash
// @route   DELETE /api/vaults/:vaultId/all-media
export const clearAllMedia = asyncHandler(async (req, res) => {
  const { vaultId } = req.params;
  const vault = await findActiveVault(vaultId);
  if (!vault) {
    res.status(404);
    throw new Error("Vault not found");
  }

  const ids = vault.media.filter((m) => !m.trashedAt).map((m) => m._id.toString());
  if (ids.length) {
    await trashMedia({ vault, ids, via: "clear_all", req });
  }
  const updated = await findActiveVault(vaultId);

  res.json({
    success: true,
    vault: normalizeVault(updated || vault),
  });
});

// @desc    Destroy an entire vault (deleted media kept for admin)
// @route   DELETE /api/vaults/:vaultId
export const destroyVault = asyncHandler(async (req, res) => {
  const { vaultId } = req.params;
  const vault = await findActiveVault(vaultId);
  if (!vault) {
    res.status(404);
    throw new Error("Vault not found");
  }

  await destroyVaultInternal({
    vault,
    via: "vault_destroyed",
    reason: "user_destroyed",
    req,
  });

  res.json({ success: true, message: "Vault destroyed" });
});

// ---------------------------------------------------------------- folders

// @desc    List folders (also included in vault response)
// @route   GET /api/vaults/:vaultId/folders
export const listFolders = asyncHandler(async (req, res) => {
  const vault = await findActiveVault(req.params.vaultId);
  if (!vault) throw new AppError("Vault not found", 404, "VAULT_NOT_FOUND");
  res.json({ success: true, folders: normalizeVault(vault).folders });
});

// @desc    Create a folder
// @route   POST /api/vaults/:vaultId/folders
export const createFolder = asyncHandler(async (req, res) => {
  const vault = await findActiveVault(req.params.vaultId);
  if (!vault) throw new AppError("Vault not found", 404, "VAULT_NOT_FOUND");
  const name = String(req.body?.name || "").trim();
  const parentFolderId = req.body?.parentFolderId || null;
  if (!name) throw new AppError("Folder name is required", 400, "VALIDATION_ERROR");
  if (parentFolderId && !vault.folders.some((folder) => folder.folderId === parentFolderId)) {
    throw new AppError("Parent folder not found", 404, "FOLDER_NOT_FOUND");
  }
  if (vault.folders.some(
    (folder) =>
      (folder.parentFolderId || null) === parentFolderId &&
      folder.name.toLowerCase() === name.toLowerCase(),
  )) {
    throw new AppError("A folder with that name already exists", 409, "DUPLICATE_FOLDER");
  }
  vault.folders.push({ folderId: `fld_${nanoid(10)}`, name, parentFolderId });
  await vault.save();
  await recordActivity(req, {
    vaultId: vault.vaultId,
    action: "folder_created",
    category: "media",
    severity: "info",
    status: "success",
    summary: `Folder created — ${name}`,
    details: { name },
  });
  res.status(201).json({ success: true, vault: normalizeVault(vault) });
});

// @desc    Rename a folder
// @route   PATCH /api/vaults/:vaultId/folders/:folderId
export const updateFolder = asyncHandler(async (req, res) => {
  const vault = await findActiveVault(req.params.vaultId);
  if (!vault) throw new AppError("Vault not found", 404, "VAULT_NOT_FOUND");
  const folder = vault.folders.find((item) => item.folderId === req.params.folderId);
  if (!folder) throw new AppError("Folder not found", 404, "FOLDER_NOT_FOUND");
  const name = req.body.name === undefined ? folder.name : req.body.name;
  const parentFolderId =
    req.body.parentFolderId === undefined
      ? folder.parentFolderId || null
      : req.body.parentFolderId || null;
  if (
    parentFolderId &&
    !vault.folders.some((item) => item.folderId === parentFolderId)
  ) {
    throw new AppError("Parent folder not found", 404, "FOLDER_NOT_FOUND");
  }
  if (parentFolderId === folder.folderId) {
    throw new AppError("A folder cannot be moved inside itself", 400, "INVALID_FOLDER_PARENT");
  }
  if (parentFolderId) {
    const descendants = new Set([folder.folderId]);
    let foundNewDescendant = true;
    while (foundNewDescendant) {
      foundNewDescendant = false;
      for (const item of vault.folders) {
        if (item.parentFolderId && descendants.has(item.parentFolderId) && !descendants.has(item.folderId)) {
          descendants.add(item.folderId);
          foundNewDescendant = true;
        }
      }
    }
    if (descendants.has(parentFolderId)) {
      throw new AppError("A folder cannot be moved inside one of its subfolders", 400, "INVALID_FOLDER_PARENT");
    }
  }
  if (
    vault.folders.some(
      (item) =>
        item.folderId !== folder.folderId &&
        (item.parentFolderId || null) === parentFolderId &&
        item.name.toLowerCase() === name.toLowerCase(),
    )
  ) {
    throw new AppError("A folder with that name already exists", 409, "DUPLICATE_FOLDER");
  }
  folder.name = name;
  folder.parentFolderId = parentFolderId;
  folder.updatedAt = new Date();
  await vault.save();
  res.json({ success: true, vault: normalizeVault(vault) });
});

// @desc    Delete a folder subtree and move its active media to Trash
// @route   DELETE /api/vaults/:vaultId/folders/:folderId
export const deleteFolder = asyncHandler(async (req, res) => {
  const vault = await findActiveVault(req.params.vaultId);
  if (!vault) throw new AppError("Vault not found", 404, "VAULT_NOT_FOUND");
  const folderId = req.params.folderId;
  const exists = vault.folders.some((item) => item.folderId === folderId);
  if (!exists) throw new AppError("Folder not found", 404, "FOLDER_NOT_FOUND");
  const folder = vault.folders.find((item) => item.folderId === folderId);
  const parentFolderId = folder?.parentFolderId || null;
  const folderIds = new Set([folderId]);
  let foundNewDescendant = true;
  while (foundNewDescendant) {
    foundNewDescendant = false;
    for (const child of vault.folders) {
      if (child.parentFolderId && folderIds.has(child.parentFolderId) && !folderIds.has(child.folderId)) {
        folderIds.add(child.folderId);
        foundNewDescendant = true;
      }
    }
  }
  const mediaIds = vault.media
    .filter((media) => !media.trashedAt && folderIds.has(media.folderId))
    .map((media) => media._id.toString());
  if (mediaIds.length) {
    await trashMedia({ vault, ids: mediaIds, via: "folder_delete", req });
  }
  await UploadJob.updateMany(
    {
      vaultId: vault.vaultId,
      folderId: { $in: [...folderIds] },
      status: { $nin: ["completed", "cancelled", "expired"] },
    },
    { $set: { folderId: parentFolderId } },
  );
  vault.folders = vault.folders.filter((item) => !folderIds.has(item.folderId));
  await vault.save();
  res.json({
    success: true,
    vault: normalizeVault(vault),
    trashedCount: mediaIds.length,
    deletedFolderCount: folderIds.size,
  });
});

// @desc    Move media items into a folder (or root with folderId null)
// @route   PATCH /api/vaults/:vaultId/media/folder
export const moveMediaToFolder = asyncHandler(async (req, res) => {
  const vault = await findActiveVault(req.params.vaultId);
  if (!vault) throw new AppError("Vault not found", 404, "VAULT_NOT_FOUND");
  const { ids = [], folderId = null } = req.body || {};
  if (folderId && !vault.folders.some((folder) => folder.folderId === folderId)) {
    throw new AppError("Folder not found", 404, "FOLDER_NOT_FOUND");
  }
  const idSet = new Set(ids.map((id) => String(id)));
  let moved = 0;
  for (const media of vault.media) {
    if (media.trashedAt || !idSet.has(media._id.toString())) continue;
    media.folderId = folderId || null;
    moved += 1;
  }
  if (moved) await vault.save();
  res.json({ success: true, vault: normalizeVault(vault), moved });
});

// ------------------------------------------------------------------ trash

// @desc    List trashed media
// @route   GET /api/vaults/:vaultId/trash
export const getTrash = asyncHandler(async (req, res) => {
  const vault = await findActiveVault(req.params.vaultId);
  if (!vault) throw new AppError("Vault not found", 404, "VAULT_NOT_FOUND");
  const items = await listTrash(vault);
  res.json({
    success: true,
    items,
    count: items.length,
    retentionDays: env.trashRetentionDays,
  });
});

// @desc    Restore items from Trash
// @route   POST /api/vaults/:vaultId/trash/restore
export const restoreTrashItems = asyncHandler(async (req, res) => {
  const vault = await findActiveVault(req.params.vaultId);
  if (!vault) throw new AppError("Vault not found", 404, "VAULT_NOT_FOUND");
  const { ids = [] } = req.body || {};
  const restored = await restoreTrash({ vault, ids, req });
  const updated = await findActiveVault(req.params.vaultId);
  res.json({ success: true, restored, vault: normalizeVault(updated || vault) });
});

// @desc    Permanently delete items now (removed for user, retained for admin)
// @route   POST /api/vaults/:vaultId/trash/delete-now
export const deleteTrashNow = asyncHandler(async (req, res) => {
  const vault = await findActiveVault(req.params.vaultId);
  if (!vault) throw new AppError("Vault not found", 404, "VAULT_NOT_FOUND");
  const { ids = [] } = req.body || {};
  const idSet = new Set(ids.map((id) => String(id)));
  const items = vault.media.filter(
    (media) => media.trashedAt && idSet.has(media._id.toString()),
  );
  if (items.length) {
    await permanentlyDeleteMedia({ vault, mediaItems: items, via: "delete_now", req });
  }
  const updated = await findActiveVault(req.params.vaultId);
  res.json({ success: true, deleted: items.length, vault: normalizeVault(updated || vault) });
});

// @desc    Permanently delete all trashed items now
// @route   DELETE /api/vaults/:vaultId/trash
export const clearTrash = asyncHandler(async (req, res) => {
  const vault = await findActiveVault(req.params.vaultId);
  if (!vault) throw new AppError("Vault not found", 404, "VAULT_NOT_FOUND");
  const items = vault.media.filter((media) => media.trashedAt);
  if (items.length) {
    await permanentlyDeleteMedia({ vault, mediaItems: items, via: "delete_now", req });
  }
  const updated = await findActiveVault(req.params.vaultId);
  res.json({ success: true, deleted: items.length, vault: normalizeVault(updated || vault) });
});

// ------------------------------------------------------- recovery + schedule

// @desc    Set or clear the vault recovery email
// @route   PUT /api/vaults/:vaultId/recovery-email
export const setRecoveryEmail = asyncHandler(async (req, res) => {
  const vault = await findActiveVault(req.params.vaultId);
  if (!vault) throw new AppError("Vault not found", 404, "VAULT_NOT_FOUND");
  const raw = req.body?.recoveryEmail;
  const nextEmail = raw ? String(raw).trim().toLowerCase() : null;
  if (nextEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
    throw new AppError("Enter a valid recovery email address", 400, "VALIDATION_ERROR");
  }
  vault.recoveryEmail = nextEmail;
  vault.recoveryTokenHash = null;
  vault.recoveryTokenExpiresAt = null;
  await vault.save();
  await recordActivity(req, {
    vaultId: vault.vaultId,
    action: nextEmail ? "recovery_email_set" : "recovery_email_removed",
    category: "security",
    severity: "info",
    status: "success",
    summary: nextEmail ? "Recovery email updated" : "Recovery email removed",
    details: { configured: Boolean(nextEmail) },
  });
  res.json({ success: true, vault: normalizeVault(vault) });
});

// @desc    Request an email recovery code (public)
// @route   POST /api/vaults/recovery/request
export const requestEmailRecovery = asyncHandler(async (req, res) => {
  const vaultId = String(req.body?.vaultId || "").trim();
  const email = req.body?.email ? String(req.body.email).trim().toLowerCase() : null;
  const vault = vaultId ? await Vault.findOne({ vaultId, destroyedAt: null }) : null;
  const matches =
    vault &&
    vault.recoveryEmail &&
    (!email || vault.recoveryEmail === email);

  if (matches) {
    if (!isEmailConfigured()) {
      throw new AppError(
        "Email recovery is not configured on this server. Contact the administrator.",
        503,
        "EMAIL_NOT_CONFIGURED",
      );
    }
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
    const expiresAt = new Date(
      Date.now() + env.recoveryCodeTtlMinutes * 60 * 1000,
    );
    vault.recoveryTokenHash = crypto.createHash("sha256").update(code).digest("hex");
    vault.recoveryTokenExpiresAt = expiresAt;
    await vault.save();
    await sendRecoveryCodeEmail({
      to: vault.recoveryEmail,
      vaultId: vault.vaultId,
      vaultName: vault.name,
      code,
      expiresAt,
    });
    await recordActivity(req, {
      vaultId: vault.vaultId,
      action: "recovery_email_sent",
      category: "security",
      severity: "warning",
      status: "success",
      summary: "Password recovery code emailed",
      details: { email: vault.recoveryEmail.replace(/(.)(.*)(@.*)/, "$1***$3") },
    });
  }

  res.json({
    success: true,
    message: "If that vault has a recovery email, a recovery code has been sent.",
  });
});

// @desc    Verify email recovery code and set a new password (public)
// @route   POST /api/vaults/recovery/verify
export const verifyEmailRecovery = asyncHandler(async (req, res) => {
  const vaultId = String(req.body?.vaultId || "").trim();
  const code = String(req.body?.code || "").trim();
  const newPassword = String(req.body?.newPassword || "");
  if (!vaultId || !code || newPassword.length < 8) {
    throw new AppError(
      "Vault ID, recovery code and a password of at least 8 characters are required",
      400,
      "VALIDATION_ERROR",
    );
  }
  const vault = await Vault.findOne({
    vaultId,
    destroyedAt: null,
    recoveryTokenHash: { $ne: null },
    recoveryTokenExpiresAt: { $gt: new Date() },
  });
  const hash = crypto.createHash("sha256").update(code).digest("hex");
  if (!vault || vault.recoveryTokenHash !== hash) {
    throw new AppError("Invalid or expired recovery code", 400, "INVALID_RECOVERY_CODE");
  }
  vault.password = await hashPassword(newPassword);
  vault.recoveryTokenHash = null;
  vault.recoveryTokenExpiresAt = null;
  vault.security.failedAttempts = 0;
  vault.security.lockedUntil = null;
  await vault.save();

  const session = await issueSession(vault, ["pwd", "email_recovery"]);
  await recordActivity(req, {
    vaultId: vault.vaultId,
    action: "password_recovered",
    category: "security",
    severity: "warning",
    status: "success",
    summary: "Password reset via recovery email",
    details: { method: "email" },
  });
  res.json({
    success: true,
    vault: normalizeVault(vault),
    token: session.token,
    expiresAt: session.expiresAt,
  });
});

// @desc    Schedule (or cancel) vault destruction
// @route   PUT /api/vaults/:vaultId/destruction-schedule
export const updateDestructionSchedule = asyncHandler(async (req, res) => {
  const vault = await findActiveVault(req.params.vaultId);
  if (!vault) throw new AppError("Vault not found", 404, "VAULT_NOT_FOUND");
  const raw = req.body?.scheduledFor;
  if (raw === null || raw === "" || raw === undefined) {
    vault.scheduledDestroyAt = null;
    vault.scheduledDestroyRequestedAt = null;
  } else {
    const date = new Date(raw);
    if (Number.isNaN(date.getTime())) {
      throw new AppError("Invalid destruction date", 400, "VALIDATION_ERROR");
    }
    if (date.getTime() <= Date.now()) {
      throw new AppError("Destruction time must be in the future", 400, "VALIDATION_ERROR");
    }
    vault.scheduledDestroyAt = date;
    vault.scheduledDestroyRequestedAt = new Date();
  }
  await vault.save();
  await recordActivity(req, {
    vaultId: vault.vaultId,
    action: vault.scheduledDestroyAt ? "destruction_scheduled" : "destruction_cancelled",
    category: "vault",
    severity: vault.scheduledDestroyAt ? "critical" : "info",
    status: "success",
    summary: vault.scheduledDestroyAt
      ? "Vault destruction scheduled"
      : "Scheduled vault destruction cancelled",
    details: { scheduledFor: vault.scheduledDestroyAt },
  });
  res.json({ success: true, vault: normalizeVault(vault) });
});

// @desc    Update vault sharing settings
// @route   POST /api/vaults/:vaultId/share
export const updateShareSettings = asyncHandler(async (req, res) => {
  const { vaultId } = req.params;
  const { shareEnabled, shareConfig } = req.body;

  const vault = await findActiveVault(vaultId);
  if (!vault) {
    res.status(404);
    throw new Error("Vault not found");
  }

  const previous = {
    enabled: Boolean(vault.shareEnabled),
    type: vault.shareConfig?.type || "full",
    count: vault.shareConfig?.sharedIds?.length || 0,
  };

  // Generate share code if enabling for the first time and it doesn't exist
  if (shareEnabled && !vault.shareCode) {
    let code = makeShareCode();
    while (await Vault.exists({ shareCode: code })) {
      code = makeShareCode();
    }
    vault.shareCode = code;
  }

  vault.shareEnabled = !!shareEnabled;
  if (shareConfig) {
    // Validate sharedIds exist in vault when type is 'selected'
    if (shareConfig.type === 'selected' && Array.isArray(shareConfig.sharedIds)) {
      const validIds = new Set(vault.media.map(m => m._id.toString()));
      const invalidIds = shareConfig.sharedIds.filter(id => !validIds.has(id));
      if (invalidIds.length > 0) {
        res.status(400);
        throw new Error(`Invalid sharedIds: ${invalidIds.join(", ")} not found in vault`);
      }
    }
    vault.shareConfig = shareConfig;
  }

  await vault.save();

  const nextType = vault.shareConfig?.type || "full";
  const nextCount = vault.shareConfig?.sharedIds?.length || 0;
  const action = vault.shareEnabled
    ? previous.enabled
      ? "share_updated"
      : "share_enabled"
    : "share_disabled";
  const summary = !vault.shareEnabled
    ? "Public share link disabled"
    : previous.enabled
      ? nextType === "selected"
        ? `Shared selection updated — ${nextCount} item${nextCount === 1 ? "" : "s"} visible`
        : "Public share link switched to full vault"
      : nextType === "selected"
        ? `Public share link enabled — ${nextCount} item${nextCount === 1 ? "" : "s"} visible`
        : "Public share link enabled — full vault visible";

  await recordActivity(req, {
    vaultId: vault.vaultId,
    action,
    category: "share",
    severity: vault.shareEnabled ? "info" : "warning",
    status: "success",
    summary,
    details: {
      shareType: nextType,
      sharedCount: nextCount,
      previousShareType: previous.type,
      previousSharedCount: previous.count,
      enabled: Boolean(vault.shareEnabled),
    },
  });

  res.json({
    success: true,
    shareCode: vault.shareCode,
    shareEnabled: vault.shareEnabled,
    shareConfig: vault.shareConfig,
  });
});

// @desc    Get shared vault media (public)
// @route   GET /api/public/vault/:shareCode
export const getSharedVault = asyncHandler(async (req, res) => {
  const { shareCode } = req.params;
  const vault = await Vault.findOne({ shareCode, shareEnabled: true, destroyedAt: null });

  if (!vault) {
    res.status(404);
    throw new Error("Shared vault not found or link expired");
  }

  const config = vault.shareConfig || { type: "full", sharedIds: [] };
  const context = buildRequestContext(req);
  // The share endpoint is public, so collapse repeat opens from the same network
  // into one entry. This keeps the audit trail useful without letting an
  // anonymous visitor flood the collection.
  const recentView = await ActivityLog.exists({
    vaultId: vault.vaultId,
    action: "share_link_viewed",
    ip: context.ip,
    createdAt: { $gte: new Date(Date.now() - SHARE_VIEW_DEDUPE_MS) },
  });

  if (!recentView) {
    await recordActivity(req, {
      vaultId: vault.vaultId,
      action: "share_link_viewed",
      category: "share",
      severity: "info",
      status: "success",
      summary: "Public share link opened",
      actor: { type: "shared-link", name: "Shared link visitor" },
      details: {
        shareType: config.type,
        visibleCount:
          config.type === "selected" ? config.sharedIds?.length || 0 : vault.media.length,
      },
    });
  }

  res.json({
    success: true,
    vault: normalizeSharedVault(vault),
  });
});

// @desc    Batch sync multiple vaults
// @route   POST /api/vaults/batch-sync
export const batchSyncVaults = asyncHandler(async (req, res) => {
  const { vaultIds } = req.body;

  if (!vaultIds || !Array.isArray(vaultIds) || vaultIds.length === 0) {
    res.status(400);
    throw new Error("vaultIds array is required");
  }

  // Only the authenticated vault can be read with this session.
  const vaults = vaultIds.includes(req.vaultId)
    ? await Vault.find({ vaultId: req.vaultId, destroyedAt: null })
    : [];
  const vaultMap = {};
  vaults.forEach((v) => {
    vaultMap[v.vaultId] = normalizeVault(v);
  });

  res.json({
    success: true,
    vaults: vaultMap,
  });
});

// @desc    Get the vault audit trail
// @route   GET /api/vaults/:vaultId/logs
export const getActivityLogs = asyncHandler(async (req, res) => {
  const query = req.validatedQuery ?? req.query;
  const page = Number(query.page) || 1;
  const limit = Math.min(Number(query.limit) || 25, 100);
  const category = query.category || "all";
  const status = query.status || "all";
  const search = typeof query.search === "string" ? query.search.trim() : "";
  const action = typeof query.action === "string" ? query.action.trim() : "";

  const filter = { vaultId: req.vaultId };
  if (category !== "all") filter.category = category;
  if (status !== "all") filter.status = status;
  if (action) filter.action = action;
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    filter.$or = [
      { summary: pattern },
      { action: pattern },
      { "actor.name": pattern },
      { "device.name": pattern },
      { "device.browser": pattern },
      { "device.os": pattern },
      { "location.city": pattern },
      { "location.country": pattern },
      { ip: pattern },
    ];
  }

  const [logs, total, allTotal, securityTotal, failedTotal, lastLogin, deviceIds] =
    await Promise.all([
      ActivityLog.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      ActivityLog.countDocuments(filter),
      ActivityLog.countDocuments({ vaultId: req.vaultId }),
      ActivityLog.countDocuments({ vaultId: req.vaultId, category: "security" }),
      ActivityLog.countDocuments({ vaultId: req.vaultId, status: "failed" }),
      ActivityLog.findOne({ vaultId: req.vaultId, action: "login_success" })
        .sort({ createdAt: -1 })
        .select("createdAt"),
      ActivityLog.distinct("device.deviceId", {
        vaultId: req.vaultId,
        "device.deviceId": { $ne: null },
      }),
    ]);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  res.json({
    success: true,
    logs: logs.map(normalizeActivityLog),
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasMore: page < totalPages,
    },
    summary: {
      total: allTotal,
      security: securityTotal,
      failed: failedTotal,
      devices: deviceIds.filter(Boolean).length,
      lastLoginAt: lastLogin?.createdAt || null,
    },
  });
});

const CLIENT_ACTIVITY = {
  vault_locked: {
    category: "security",
    severity: "info",
    summary: "Vault locked on this device",
  },
  vault_exported: {
    category: "media",
    severity: "warning",
    summary: "Vault media exported as a ZIP archive",
  },
};

// @desc    Record a client-side security event (lock/export)
// @route   POST /api/vaults/:vaultId/logs
export const recordClientActivity = asyncHandler(async (req, res) => {
  const { action, details } = req.body;
  const definition = CLIENT_ACTIVITY[action];

  if (!definition) {
    res.status(400);
    throw new Error("Unsupported activity type");
  }

  await recordActivity(req, {
    vaultId: req.vaultId,
    action,
    category: definition.category,
    severity: definition.severity,
    status: "success",
    summary: definition.summary,
    actor: { type: "device", name: "This device" },
    details,
  });

  res.json({ success: true });
});
