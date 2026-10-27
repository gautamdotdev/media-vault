import mongoose from "mongoose";

const encryptedSecretSchema = new mongoose.Schema(
  {
    v: { type: Number, default: 1 },
    keyId: { type: String, required: true },
    iv: { type: String, required: true },
    tag: { type: String, required: true },
    data: { type: String, required: true },
  },
  { _id: false },
);

const usageSnapshotSchema = new mongoose.Schema(
  {
    storageBytes: { type: Number, default: null },
    bandwidthBytes: { type: Number, default: null },
    transformations: { type: Number, default: null },
    credits: { type: Number, default: null },
    plan: { type: String, default: null },
    fetchedAt: { type: Date, default: null },
    error: { type: String, default: null },
  },
  { _id: false },
);

const healthSchema = new mongoose.Schema(
  {
    state: { type: String, enum: ["ok", "degraded", "down"], default: "ok" },
    checkedAt: { type: Date, default: null },
    lastError: { type: String, default: null },
  },
  { _id: false },
);

const storageAccountSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, index: true },
    label: { type: String, required: true, maxlength: 120 },
    source: { type: String, enum: ["env", "db"], required: true },
    cloudName: { type: String, required: true, unique: true, index: true },
    // Secrets are never selected unless explicitly asked for.
    apiKeyEnc: { type: encryptedSecretSchema, select: false },
    apiSecretEnc: { type: encryptedSecretSchema, select: false },
    apiKeyLast4: { type: String, default: null },
    status: {
      type: String,
      enum: ["active", "readonly", "draining", "disabled"],
      default: "active",
      index: true,
    },
    priority: { type: Number, default: 100 },
    weight: { type: Number, default: 1 },
    capacityBytes: { type: Number, default: null },
    maxFileBytes: { type: Number, default: null },
    trackedBytes: { type: Number, default: 0 },
    assetCount: { type: Number, default: 0 },
    archivedBytes: { type: Number, default: 0 },
    archivedCount: { type: Number, default: 0 },
    supersededCount: { type: Number, default: 0 },
    usageSnapshot: { type: usageSnapshotSchema, default: () => ({}) },
    health: { type: healthSchema, default: () => ({}) },
    createdBy: { type: String, default: null },
  },
  { timestamps: true, bufferCommands: false },
);

storageAccountSchema.index({ status: 1, priority: 1 });

export const StorageAccount = mongoose.model("StorageAccount", storageAccountSchema);
