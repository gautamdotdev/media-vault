import mongoose from "mongoose";

const storageSettingsSchema = new mongoose.Schema(
  {
    _id: { type: String, default: "global" },
    strategy: {
      type: String,
      enum: ["fill-first", "least-used", "round-robin"],
      default: "fill-first",
    },
    fillThresholdPct: { type: Number, default: 90, min: 1, max: 100 },
    defaultAcceptingUploads: { type: Boolean, default: true },
    primaryStorageAccountKey: { type: String, default: null },
    primaryServerUrl: { type: String, default: null },
    secondaryServerUrl: { type: String, default: null },
    rateLimits: {
      general: { type: Number, default: 300, min: 1, max: 100000 },
      access: { type: Number, default: 10, min: 1, max: 100000 },
      sensitive: { type: Number, default: 30, min: 1, max: 100000 },
      vault: { type: Number, default: 120, min: 1, max: 100000 },
      uploadJob: { type: Number, default: 60, min: 1, max: 100000 },
      admin: { type: Number, default: 20, min: 1, max: 100000 },
    },
    rateLimitExemptVaultIds: { type: [String], default: [] },
    uploadMaxFileBytesOverride: {
      type: Number,
      default: null,
      min: 1,
      max: 5 * 1024 * 1024 * 1024,
    },
    roundRobinCursor: { type: Number, default: 0 },
    // Replication: store multiple copies of every uploaded asset across
    // configured storage accounts/providers. `replicationCopies` is the total
    // number of copies including the primary copy.
    replicationEnabled: { type: Boolean, default: false },
    replicationCopies: { type: Number, default: 2, min: 1, max: 5 },
    replicationTargetKeys: { type: [String], default: [] },
  },
  { timestamps: true, bufferCommands: false },
);

export const StorageSettings = mongoose.model("StorageSettings", storageSettingsSchema);

export async function getStorageSettings() {
  return (
    (await StorageSettings.findById("global")) ||
    (await StorageSettings.create({ _id: "global" }))
  );
}
