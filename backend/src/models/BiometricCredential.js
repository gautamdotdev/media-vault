import mongoose from "mongoose";

const biometricCredentialSchema = new mongoose.Schema(
  {
    vaultId: { type: String, required: true, index: true },
    // base64url credential ID returned by the authenticator
    credentialId: { type: String, unique: true, index: true, required: true },
    // COSE public key bytes, stored as a Buffer
    publicKey: { type: Buffer, required: true },
    counter: { type: Number, default: 0 },
    transports: [{ type: String }],
    deviceName: { type: String, default: "Unknown device" },
    deviceType: {
      type: String,
      enum: ["singleDevice", "multiDevice"],
      default: "singleDevice",
    },
    backedUp: { type: Boolean, default: false },
    lastUsedAt: { type: Date, default: null },
    disabledAt: { type: Date, default: null },
  },
  { timestamps: true, bufferCommands: false },
);

export const BiometricCredential = mongoose.model(
  "BiometricCredential",
  biometricCredentialSchema,
);
