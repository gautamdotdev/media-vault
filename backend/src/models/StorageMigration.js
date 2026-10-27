import mongoose from "mongoose";

const storageMigrationSchema = new mongoose.Schema(
  {
    sourceKey: { type: String, required: true, index: true },
    targetKey: { type: String, required: true },
    status: {
      type: String,
      enum: ["pending", "running", "paused", "completed", "failed", "cancelled"],
      default: "pending",
      index: true,
    },
    cursor: { type: String, default: null },
    movedCount: { type: Number, default: 0 },
    failedCount: { type: Number, default: 0 },
    lastError: { type: String, default: null },
    startedBy: { type: String, default: null },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true, bufferCommands: false },
);

storageMigrationSchema.index({ status: 1, updatedAt: -1 });

export const StorageMigration = mongoose.model("StorageMigration", storageMigrationSchema);
