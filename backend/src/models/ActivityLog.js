import mongoose from "mongoose";

const deviceSchema = new mongoose.Schema(
  {
    deviceId: { type: String, default: null },
    name: { type: String, default: "Unknown device" },
    type: { type: String, enum: ["desktop", "mobile", "tablet", "unknown"], default: "unknown" },
    browser: { type: String, default: "Unknown browser" },
    browserVersion: { type: String, default: null },
    os: { type: String, default: "Unknown OS" },
    platform: { type: String, default: null },
    language: { type: String, default: null },
    timezone: { type: String, default: null },
    screen: { type: String, default: null },
    userAgent: { type: String, default: null },
  },
  { _id: false },
);

const locationSchema = new mongoose.Schema(
  {
    city: { type: String, default: null },
    region: { type: String, default: null },
    country: { type: String, default: null },
    countryCode: { type: String, default: null },
    timezone: { type: String, default: null },
    latitude: { type: Number, default: null },
    longitude: { type: Number, default: null },
    source: { type: String, default: "unknown" },
  },
  { _id: false },
);

const actorSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["owner", "device", "shared-link", "system", "unknown"],
      default: "owner",
    },
    name: { type: String, default: "Vault owner" },
    credentialId: { type: String, default: null },
  },
  { _id: false },
);

const activityLogSchema = new mongoose.Schema(
  {
    vaultId: { type: String, required: true, index: true },
    action: { type: String, required: true, index: true },
    category: {
      type: String,
      enum: ["security", "share", "media", "vault", "settings"],
      default: "vault",
      index: true,
    },
    severity: {
      type: String,
      enum: ["info", "success", "warning", "critical"],
      default: "info",
    },
    status: {
      type: String,
      enum: ["success", "failed", "warning"],
      default: "success",
    },
    summary: { type: String, required: true, maxlength: 500 },
    actor: { type: actorSchema, default: () => ({}) },
    ip: { type: String, default: null },
    location: { type: locationSchema, default: () => ({}) },
    device: { type: deviceSchema, default: () => ({}) },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true, bufferCommands: false },
);

activityLogSchema.index({ vaultId: 1, createdAt: -1 });
activityLogSchema.index({ vaultId: 1, action: 1, createdAt: -1 });
activityLogSchema.index({ vaultId: 1, category: 1, createdAt: -1 });
activityLogSchema.index({ vaultId: 1, status: 1, createdAt: -1 });
// Keep a bounded audit trail. 180 days is long enough to investigate an
// incident without retaining device/location data indefinitely.
activityLogSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: 60 * 60 * 24 * 180 },
);

export const ActivityLog = mongoose.model("ActivityLog", activityLogSchema);
