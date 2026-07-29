import { Vault } from "../models/Vault.js";
import {
  deleteCloudinaryAsset,
  uploadFileToCloudinary,
} from "../services/cloudinaryService.js";
import {
  makeVaultId,
  normalizeVault,
  toVaultMap,
  makeShareCode,
  normalizeSharedVault,
} from "../utils/vault.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import crypto from "crypto";

// @desc    Get health status
// @route   GET /api/health
export const getHealth = asyncHandler(async (_req, res) => {
  res.json({ success: true, message: "Vault API is running" });
});

// @desc    Get multiple vaults by IDs
// @route   GET /api/vaults?ids=id1,id2
export const getVaults = asyncHandler(async (req, res) => {
  const rawIds = typeof req.query.ids === "string" ? req.query.ids : "";
  const ids = rawIds
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);

  if (!ids.length) {
    return res.json({ success: true, vaults: {} });
  }

  const vaults = await Vault.find({ vaultId: { $in: ids } }).sort({
    updatedAt: -1,
  });
  res.json({
    success: true,
    vaults: toVaultMap(vaults.map(normalizeVault)),
  });
});

// @desc    Create a new vault
// @route   POST /api/vaults
export const createVault = asyncHandler(async (req, res) => {
  const { name, password, description = "" } = req.body;

  if (!name || !password) {
    res.status(400);
    throw new Error("Name and password are required");
  }

  let vaultId = makeVaultId();
  // Ensure uniqueness
  while (await Vault.exists({ vaultId })) {
    vaultId = makeVaultId();
  }

  const vault = await Vault.create({
    vaultId,
    name: String(name).trim(),
    description: String(description).trim(),
    password,
    themeColor: "#ffffff",
    media: [],
  });

  res.status(201).json({
    success: true,
    vault: normalizeVault(vault),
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
  if (!vault || vault.password !== password) {
    res.status(401);
    throw new Error("Incorrect Vault ID or password");
  }

  res.json({
    success: true,
    vault: normalizeVault(vault),
  });
});

// @desc    Get vault media with pagination
// @route   GET /api/vaults/:vaultId/media
export const getVaultMedia = asyncHandler(async (req, res) => {
  const { vaultId } = req.params;
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 20;
  const filter = req.query.filter || 'all';
  const sort = req.query.sort || 'newest';
  const search = req.query.search || '';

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
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 20;
  const filter = req.query.filter || 'all';
  const search = req.query.search || '';

  const vault = await Vault.findOne({ shareCode, shareEnabled: true });

  if (!vault) {
    res.status(404);
    throw new Error("Shared vault not found or link expired");
  }

  let media = [...vault.media];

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
  if (password !== undefined) vault.password = password;
  if (themeColor !== undefined) vault.themeColor = themeColor;

  if (Array.isArray(media)) {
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

  const exists = await Vault.exists({ vaultId });
  if (!exists) {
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

  // Atomic prepend
  const updated = await Vault.findOneAndUpdate(
    { vaultId },
    { $push: { media: { $each: validMedia, $position: 0 } } },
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

// @desc    Get Cloudinary signed upload signature
// @route   POST /api/uploads/sign
export const getUploadSignature = asyncHandler(async (req, res) => {
  const { folder = "vaults", resourceType = "auto" } = req.body;

  const timestamp = Math.floor(Date.now() / 1000);
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (!cloudName || !apiKey || !apiSecret) {
    res.status(500);
    throw new Error("Cloudinary configuration missing");
  }

  // Only sign folder + timestamp.
  // resource_type is a URL path segment (/image/upload) → excluded from signature.
  // quality / fetch_format are transformation params → excluded from signature.
  const paramsToSign = { folder, timestamp };

  // Cloudinary spec: SHA1(sorted_param_string + api_secret)  — plain hash, NOT HMAC
  const stringToSign = Object.keys(paramsToSign)
    .sort()
    .map((key) => `${key}=${paramsToSign[key]}`)
    .join("&");

  const signature = crypto
    .createHash("sha1")
    .update(stringToSign + apiSecret)
    .digest("hex");

  res.json({
    success: true,
    signature,
    timestamp,
    api_key: apiKey,
    cloud_name: cloudName,
    folder,
    resource_type: resourceType,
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

  const vaults = await Vault.find({ vaultId: { $in: vaultIds } });
  const vaultMap = {};
  vaults.forEach((v) => {
    vaultMap[v.vaultId] = normalizeVault(v);
  });

  res.json({
    success: true,
    vaults: vaultMap,
  });
});
