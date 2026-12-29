import mongoose from "mongoose";

const uploadJobSchema = new mongoose.Schema(
  {
    jobId: { type: String, required: true, unique: true, index: true },
    clientId: { type: String, required: true },
    vaultId: { type: String, required: true, index: true },
    batchId: { type: String, default: null, index: true },
    fileName: { type: String, required: true },
    fileSize: { type: Number, required: true },
    mimeType: { type: String, default: null },
    resourceType: { type: String, enum: ["image", "video", "auto"], default: "auto" },
    fingerprint: { type: String, default: null, index: true },
    folderId: { type: String, default: null },
    storageAccountKey: { type: String, required: true, index: true },
    publicId: { type: String, required: true, index: true },
    uploadId: { type: String, required: true },
    chunked: { type: Boolean, default: false },
    chunkSize: { type: Number, default: 0 },
    totalChunks: { type: Number, default: 1 },
    uploadedChunks: { type: [Number], default: [] },
    bytesUploaded: { type: Number, default: 0 },
    status: {
      type: String,
      enum: [
        "created",
        "uploading",
        "uploaded",
        "finalizing",
        "completed",
        "retrying",
        "stalled",
        "failed",
        "cancelled",
        "expired",
      ],
      default: "created",
      index: true,
    },
    attempts: { type: Number, default: 0 },
    autoRetryRound: { type: Number, default: 0 },
    lastError: {
      code: { type: String, default: null },
      message: { type: String, default: null },
      retryable: { type: Boolean, default: true },
      at: { type: Date, default: null },
    },
    deviceId: { type: String, default: null },
    deviceName: { type: String, default: null },
    heartbeatAt: { type: Date, default: null },
    mediaId: { type: String, default: null },
    completedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
  },
  { timestamps: true, bufferCommands: false },
);

uploadJobSchema.index({ vaultId: 1, clientId: 1 }, { unique: true });
uploadJobSchema.index({ vaultId: 1, status: 1, updatedAt: -1 });
uploadJobSchema.index({ status: 1, heartbeatAt: 1 });
uploadJobSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const UploadJob = mongoose.model("UploadJob", uploadJobSchema);
