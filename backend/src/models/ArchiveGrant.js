import mongoose from "mongoose";

const archiveGrantSchema = new mongoose.Schema(
  {
    vaultId: { type: String, required: true, index: true },
    requestId: { type: String, default: null, index: true },
    all: { type: Boolean, default: false },
    archivedIds: { type: [String], default: [] },
    allowView: { type: Boolean, default: true },
    allowDownload: { type: Boolean, default: false },
    startsAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true, index: true },
    revokedAt: { type: Date, default: null },
    revokedBy: { type: String, default: null },
    approvedBy: { type: String, default: null },
    accessCount: { type: Number, default: 0 },
    lastAccessAt: { type: Date, default: null },
  },
  { timestamps: true, bufferCommands: false },
);

archiveGrantSchema.index({ vaultId: 1, expiresAt: 1 });

export const ArchiveGrant = mongoose.model("ArchiveGrant", archiveGrantSchema);
