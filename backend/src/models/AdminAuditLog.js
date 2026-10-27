import mongoose from "mongoose";

const adminAuditLogSchema = new mongoose.Schema(
  {
    adminVaultId: { type: String, required: true, index: true },
    action: { type: String, required: true, index: true },
    target: {
      type: { type: String, default: null },
      id: { type: String, default: null },
    },
    details: { type: Object, default: {} },
    ip: { type: String, default: null },
    userAgent: { type: String, default: null },
  },
  { timestamps: true, bufferCommands: false },
);

adminAuditLogSchema.index({ createdAt: -1 });
adminAuditLogSchema.index({ action: 1, createdAt: -1 });
// Audit history is retained for roughly two years.
adminAuditLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 2 * 365 * 24 * 60 * 60 });

export const AdminAuditLog = mongoose.model("AdminAuditLog", adminAuditLogSchema);
