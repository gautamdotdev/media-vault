import mongoose from "mongoose";

const adminSessionSchema = new mongoose.Schema(
  {
    jtiHash: { type: String, required: true, unique: true, index: true },
    vaultId: { type: String, required: true, index: true },
    createdAt: { type: Date, default: Date.now },
    lastSeenAt: { type: Date, default: Date.now },
    idleExpiresAt: { type: Date, required: true },
    absoluteExpiresAt: { type: Date, required: true },
    ip: { type: String, default: null },
    userAgent: { type: String, default: null },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true, bufferCommands: false },
);

adminSessionSchema.index({ absoluteExpiresAt: 1 }, { expireAfterSeconds: 0 });

export const AdminSession = mongoose.model("AdminSession", adminSessionSchema);
