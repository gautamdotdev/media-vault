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
    roundRobinCursor: { type: Number, default: 0 },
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
