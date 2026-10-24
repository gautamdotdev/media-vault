import { Vault } from "../models/Vault.js";
import { BiometricCredential } from "../models/BiometricCredential.js";
import { deleteCloudinaryAsset } from "../services/cloudinaryService.js";
import {
  makeVaultId,
  normalizeVault,
  toVaultMap,
  makeShareCode,
  normalizeSharedVault,
} from "../utils/vault.js";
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

  const vaults = await Vault.find({ vaultId: req.vaultId });
  res.json({
    success: true,
    vaults: toVaultMap(vaults.map(normalizeVault)),
  });
});

// @desc    Create a new vault
// @route   POST /api/vaults
export const createVault = asyncHandler(async (req, res) => {
  const { name, password, description = "", biometricRequired = false } = req.body;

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

  const vault = await Vault.findOne({ vaultId });
  if (!vault) {
    res.status(401);
    throw new Error("Incorrect Vault ID or password");
  }

  if (isLocked(vault)) {
    res.status(423);
    const retryAt = new Date(vault.security.lockedUntil).toISOString();
    throw new Error(`Too many failed attempts. Try again after ${retryAt}.`);
  }

  const { valid, needsRehash } = await verifyPassword(password, vault.password);
  if (!valid) {
    await registerFailedAttempt(vault);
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
    return res.json({
      success: true,
      biometricRequired: true,
      vaultId: vault.vaultId,
      pendingToken: pending.token,
      expiresAt: pending.expiresAt,
    });
  }

  const session = await issueSession(vault);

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
  const vault = await Vault.findOne({ vaultId: req.vaultId });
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

  const vault = await Vault.findOne({ vaultId });
  if (!vault) {
    res.status(404);
    throw new Error("Vault not found");
  }

  let media = [...vault.media];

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
    media: paginatedMedia,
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

  const vault = await Vault.findOne({ shareCode, shareEnabled: true });

  if (!vault) {
    res.status(404);
    throw new Error("Shared vault not found or link expired");
  }

  let media = [...vault.media];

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
    media: paginatedMedia,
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
  const { name, description, password, themeColor, media } = req.body;

  const vault = await Vault.findOne({ vaultId });
  if (!vault) {
    res.status(404);
    throw new Error("Vault not found");
  }

  if (name !== undefined) vault.name = String(name).trim();
  if (description !== undefined) vault.description = String(description).trim();
  if (password !== undefined) vault.password = await hashPassword(password);
  if (themeColor !== undefined) vault.themeColor = themeColor;

  if (Array.isArray(media)) {
    const newMediaIds = new Set(media.map((m) => m.id));
    vault.media = media.map((m) => ({
      _id: m.id,
      type: m.type,
      name: m.name,
      size: m.size,
      date: m.date,
      starred: m.starred,
      url: m.url,
      duration: m.duration,
      cloudinaryPublicId: m.cloudinaryPublicId,
    }));

    // Prune sharedIds if in 'selected' mode
    if (vault.shareConfig?.type === 'selected' && Array.isArray(vault.shareConfig.sharedIds)) {
      vault.shareConfig.sharedIds = vault.shareConfig.sharedIds.filter(id => newMediaIds.has(id));
    }
  }

  await vault.save();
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

  const vault = await Vault.findOne({ vaultId });
  if (!vault) {
    res.status(404);
    throw new Error("Vault not found");
  }

  if (!media || !Array.isArray(media) || !media.length) {
    res.status(400);
    throw new Error("No media data provided");
  }

  // Build clean subdocuments for Mongoose.
  // ⚠️  Do NOT set _id manually — Mongoose mediaSchema uses ObjectId for _id.
  //     Passing a UUID string causes a CastError. Let Mongoose auto-generate it.
  const validMedia = media.map((m) => ({
    type: m.type,
    name: m.name,
    size: m.size,
    date: m.date || new Date().toISOString(),
    starred: false,
    url: m.url,
    // frontend sends cloudinaryPublicId (not public_id) after Cloudinary direct upload
    cloudinaryPublicId: m.cloudinaryPublicId || m.public_id || null,
    // Only set duration if it has a real value; undefined would coerce oddly on String type
    ...(m.duration != null ? { duration: String(m.duration) } : {}),
  }));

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

  res.json({
    success: true,
    vault: normalizeVault(updated),
  });
});

// @desc    Toggle star on media item
// @route   PATCH /api/vaults/:vaultId/media/:mediaId/star
export const toggleStar = asyncHandler(async (req, res) => {
  const { vaultId, mediaId } = req.params;
  const vault = await Vault.findOne({ vaultId });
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

// @desc    Delete specific media items
// @route   DELETE /api/vaults/:vaultId/media
export const deleteMedia = asyncHandler(async (req, res) => {
  const { vaultId } = req.params;
  const { ids = [] } = req.body;

  const vault = await Vault.findOne({ vaultId });
  if (!vault) {
    res.status(404);
    throw new Error("Vault not found");
  }

  const removeSet = new Set(ids.map((id) => id.toString()));
  const removed = vault.media.filter((m) => removeSet.has(m._id.toString()));

  // Delete from Cloudinary
  for (const mediaItem of removed) {
    if (mediaItem.cloudinaryPublicId) {
      await deleteCloudinaryAsset(mediaItem.cloudinaryPublicId, mediaItem.type);
    }
  }

  vault.media = vault.media.filter((m) => !removeSet.has(m._id.toString()));

  // Prune sharedIds if in 'selected' mode
  if (vault.shareConfig?.type === 'selected' && Array.isArray(vault.shareConfig.sharedIds)) {
    vault.shareConfig.sharedIds = vault.shareConfig.sharedIds.filter(id => !removeSet.has(id));
  }

  await vault.save();

  res.json({
    success: true,
    vault: normalizeVault(vault),
  });
});

// @desc    Clear all media from a vault
// @route   DELETE /api/vaults/:vaultId/all-media
export const clearAllMedia = asyncHandler(async (req, res) => {
  const { vaultId } = req.params;
  const vault = await Vault.findOne({ vaultId });
  if (!vault) {
    res.status(404);
    throw new Error("Vault not found");
  }

  // Delete all from Cloudinary
  for (const mediaItem of vault.media) {
    if (mediaItem.cloudinaryPublicId) {
      await deleteCloudinaryAsset(mediaItem.cloudinaryPublicId, mediaItem.type);
    }
  }

  vault.media = [];

  // Clear sharedIds when all media is removed
  if (vault.shareConfig?.type === 'selected') {
    vault.shareConfig.sharedIds = [];
  }

  await vault.save();

  res.json({
    success: true,
    vault: normalizeVault(vault),
  });
});

// @desc    Destroy an entire vault
// @route   DELETE /api/vaults/:vaultId
export const destroyVault = asyncHandler(async (req, res) => {
  const { vaultId } = req.params;
  const vault = await Vault.findOne({ vaultId });
  if (!vault) {
    res.status(404);
    throw new Error("Vault not found");
  }

  // Delete all assets from Cloudinary
  for (const mediaItem of vault.media) {
    if (mediaItem.cloudinaryPublicId) {
      await deleteCloudinaryAsset(mediaItem.cloudinaryPublicId, mediaItem.type);
    }
  }

  await vault.deleteOne();
  res.json({ success: true, message: "Vault destroyed" });
});

// @desc    Update vault sharing settings
// @route   POST /api/vaults/:vaultId/share
export const updateShareSettings = asyncHandler(async (req, res) => {
  const { vaultId } = req.params;
  const { shareEnabled, shareConfig } = req.body;

  const vault = await Vault.findOne({ vaultId });
  if (!vault) {
    res.status(404);
    throw new Error("Vault not found");
  }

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
  const vault = await Vault.findOne({ shareCode, shareEnabled: true });

  if (!vault) {
    res.status(404);
    throw new Error("Shared vault not found or link expired");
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
    ? await Vault.find({ vaultId: req.vaultId })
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
