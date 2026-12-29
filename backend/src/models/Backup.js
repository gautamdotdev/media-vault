import mongoose from "mongoose";

const backupSchema = new mongoose.Schema(
  {
    backupId: { type: String, required: true, unique: true, index: true },
    type: { type: String, enum: ["manual", "scheduled"], default: "manual" },
    status: {
      type: String,
      enum: ["running", "completed", "failed"],
      default: "completed",
      index: true,
    },
    note: { type: String, default: "" },
    createdBy: { type: String, default: null },
    scope: { type: String, default: "all-vaults" },
    vaultCount: { type: Number, default: 0 },
    mediaCount: { type: Number, default: 0 },
    sizeBytes: { type: Number, default: 0 },
    payload: { type: mongoose.Schema.Types.Mixed, default: null },
    completedAt: { type: Date, default: null },
    error: { type: String, default: null },
  },
  { timestamps: true, bufferCommands: false },
);

backupSchema.index({ createdAt: -1 });

export const Backup = mongoose.model("Backup", backupSchema);
