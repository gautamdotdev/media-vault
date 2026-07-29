import mongoose from "mongoose";

const biometricCredentialSchema = new mongoose.Schema(
  {
    // Unique identifier for this credential
    credentialId: {
      type: String,
      unique: true,
      index: true,
      required: true,
    },
    // Device fingerprint/identifier
    deviceId: {
      type: String,
      required: true,
      index: true,
    },
    // Public key from WebAuthn
    publicKey: {
      type: String, // Stored as base64
      required: true,
    },
    // Counter for preventing cloned authenticators
    signCount: {
      type: Number,
      default: 0,
    },
    // Device information
    deviceName: {
      type: String,
      default: "Unknown Device",
    },
    // Attestation data if needed
    attestationObject: {
      type: String, // Stored as base64
      default: null,
    },
    // Last verification timestamp
    lastVerified: {
      type: Date,
      default: null,
    },
    // Whether this credential is active
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true, bufferCommands: false },
);

export const BiometricCredential = mongoose.model(
  "BiometricCredential",
  biometricCredentialSchema,
);
