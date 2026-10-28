import mongoose from "mongoose";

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
  },
  { timestamps: true, bufferCommands: false },
);

const vaultSchema = new mongoose.Schema(
  {
    vaultId: { type: String, unique: true, index: true, required: true },
    name: { type: String, required: true },
    description: { type: String, default: "" },
    password: { type: String, required: true },
    themeColor: { type: String, default: "#ffffff" },
    media: [mediaSchema],
    shareCode: { type: String, unique: true, sparse: true, index: true },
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
    // --- v2 additive fields ---
    storageAccountKey: { type: String, default: null },
    storagePin: { type: String, default: null },
    destroyedAt: { type: Date, default: null },
    destroyedReason: { type: String, default: null },
  },
  { timestamps: true, bufferCommands: false },
);

vaultSchema.index({ destroyedAt: 1 }, { sparse: true });

export const Vault = mongoose.model("Vault", vaultSchema);
