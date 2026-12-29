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
