import mongoose from "mongoose";

const replicaSchema = new mongoose.Schema(
  {
    provider: { type: String, enum: ["cloudinary", "r2"], default: "cloudinary" },
    storageAccountKey: { type: String, required: true },
    publicId: { type: String, required: true },
    url: { type: String, default: null },
    resourceType: { type: String, default: "image" },
    format: { type: String, default: null },
    sizeBytes: { type: Number, default: 0 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const mediaSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ["image", "video"], required: true },
    name: { type: String, required: true },
    size: { type: String, required: true },
    date: { type: String, required: true },
    starred: { type: Boolean, default: false },
    url: { type: String, default: null },
    duration: { type: String, default: undefined },
    cloudinaryPublicId: { type: String, default: null },
    // --- v2 additive fields (old documents stay valid) ---
    storageAccountKey: { type: String, default: "default" },
    sizeBytes: { type: Number, default: null },
    resourceType: { type: String, default: null },
    format: { type: String, default: null },
    width: { type: Number, default: null },
    height: { type: Number, default: null },
    uploadJobId: { type: String, default: null },
    migratedFrom: { type: Object, default: null },
    // --- folders + replicated storage + trash ---
    folderId: { type: String, default: null, index: true },
    replicas: { type: [replicaSchema], default: [] },
    trashedAt: { type: Date, default: null },
    trashExpiresAt: { type: Date, default: null },
    trashPreviousFolderId: { type: String, default: null },
    deletedVia: { type: String, default: null },
  },
  { timestamps: true, bufferCommands: false },
);

const folderSchema = new mongoose.Schema(
  {
    folderId: { type: String, required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    parentFolderId: { type: String, default: null, index: true },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const vaultSchema = new mongoose.Schema(
  {
    vaultId: { type: String, unique: true, required: true },
    name: { type: String, required: true },
    description: { type: String, default: "" },
    password: { type: String, required: true },
    themeColor: { type: String, default: "#ffffff" },
    media: [mediaSchema],
    folders: { type: [folderSchema], default: [] },
    shareCode: { type: String, unique: true, sparse: true },
    shareEnabled: { type: Boolean, default: false },
    shareConfig: {
      type: { type: String, enum: ["full", "selected"], default: "full" },
      sharedIds: [{ type: String }],
    },
    status: {
      type: String,
      enum: ["active", "pending"],
      default: "active",
    },
    // Grants access to the /admin console. The ADMIN_VAULT_IDS env list still
    // works, but this flag lets the admin-vault seed script manage admins in
    // the database without a redeploy.
    isAdmin: { type: Boolean, default: false },
    pendingExpiresAt: { type: Date, default: null },
    security: {
      biometricRequired: { type: Boolean, default: false },
      webauthnUserId: { type: String, default: null },
      recoveryCodeHashes: [{ type: String }],
      failedAttempts: { type: Number, default: 0 },
      lockedUntil: { type: Date, default: null },
    },
    // --- email recovery ---
    recoveryEmail: { type: String, default: null, lowercase: true, trim: true },
    recoveryTokenHash: { type: String, default: null },
    recoveryTokenExpiresAt: { type: Date, default: null },
    // --- scheduled destruction ---
    scheduledDestroyAt: { type: Date, default: null, index: true },
    scheduledDestroyRequestedAt: { type: Date, default: null },
    // --- v2 additive fields ---
    storageAccountKey: { type: String, default: null },
    storagePin: { type: String, default: null },
    destroyedAt: { type: Date, default: null },
    destroyedReason: { type: String, default: null },
  },
  { timestamps: true, bufferCommands: false },
);

vaultSchema.index({ destroyedAt: 1 }, { sparse: true });
vaultSchema.index({ "media.trashExpiresAt": 1 }, { sparse: true });

export const Vault = mongoose.model("Vault", vaultSchema);
