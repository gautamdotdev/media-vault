import mongoose from "mongoose";

const archivedMediaSchema = new mongoose.Schema(
  {
    vaultId: { type: String, required: true, index: true },
    vaultName: { type: String, default: null },
    originalMediaId: { type: String, required: true },
    type: { type: String, enum: ["image", "video"], required: true },
    name: { type: String, required: true },
    size: { type: String, default: null },
    sizeBytes: { type: Number, default: 0 },
    date: { type: String, default: null },
    duration: { type: String, default: null },
    format: { type: String, default: null },
    originalUrl: { type: String, default: null },
    originalPublicId: { type: String, default: null },
    archivedPublicId: { type: String, required: true },
    storageAccountKey: { type: String, default: "default", index: true },
    replicas: { type: [Object], default: [] },
    resourceType: { type: String, default: "image" },
    moveState: {
      type: String,
      enum: ["pending", "moved", "failed", "kept"],
      default: "pending",
      index: true,
    },
    moveAttempts: { type: Number, default: 0 },
    moveError: { type: String, default: null },
    storageDeleteStatus: {
      type: String,
      enum: ["pending", "deleted", "failed"],
      default: null,
    },
    storageDeletedAt: { type: Date, default: null },
    storageDeleteError: { type: String, default: null },
    deletedAt: { type: Date, default: Date.now, index: true },
    deletedVia: {
      type: String,
      enum: [
        "user_delete",
        "clear_all",
        "vault_destroyed",
        "admin",
        "delete_now",
        "trash_expired",
        "scheduled_destroy",
      ],
      default: "user_delete",
    },
    deleteBatchId: { type: String, default: null, index: true },
    deletedBy: {
      deviceId: { type: String, default: null },
      ip: { type: String, default: null },
    },
    status: {
      type: String,
      enum: ["archived", "restored", "deleted"],
      default: "archived",
      index: true,
    },
    restoredAt: { type: Date, default: null },
    migratedFrom: { type: Object, default: null },
  },
  { timestamps: true, bufferCommands: false },
);

archivedMediaSchema.index({ vaultId: 1, originalMediaId: 1 }, { unique: true });
archivedMediaSchema.index({ vaultId: 1, deletedAt: -1 });
archivedMediaSchema.index({ storageAccountKey: 1, moveState: 1 });

export const ArchivedMedia = mongoose.model("ArchivedMedia", archivedMediaSchema);
