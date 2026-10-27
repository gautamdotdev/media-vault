import mongoose from "mongoose";

const archiveRequestSchema = new mongoose.Schema(
  {
    vaultId: { type: String, required: true, index: true },
    scope: {
      type: { type: String, enum: ["all", "selected"], default: "all" },
      archivedIds: [{ type: String }],
    },
    note: { type: String, maxlength: 500, default: "" },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected", "cancelled", "expired"],
      default: "pending",
      index: true,
    },
    requestedBy: {
      deviceId: { type: String, default: null },
      ip: { type: String, default: null },
    },
    decidedBy: { type: String, default: null },
    decisionNote: { type: String, maxlength: 500, default: null },
    decidedAt: { type: Date, default: null },
    grantId: { type: String, default: null },
  },
  { timestamps: true, bufferCommands: false },
);

archiveRequestSchema.index({ vaultId: 1, createdAt: -1 });
archiveRequestSchema.index(
  { vaultId: 1 },
  { unique: true, partialFilterExpression: { status: "pending" } },
);

export const ArchiveRequest = mongoose.model("ArchiveRequest", archiveRequestSchema);
