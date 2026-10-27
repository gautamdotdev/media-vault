import mongoose from "mongoose";

const webAuthnChallengeSchema = new mongoose.Schema(
  {
    vaultId: { type: String, required: true, index: true },
    purpose: {
      type: String,
      enum: ["registration", "authentication", "admin-authentication", "admin-registration"],
      required: true,
    },
    challenge: { type: String, required: true },
    // MongoDB TTL index removes abandoned ceremonies after 5 minutes.
    expiresAt: { type: Date, required: true, expires: 300 },
  },
  { timestamps: true, bufferCommands: false },
);

webAuthnChallengeSchema.index({ vaultId: 1, purpose: 1 });

export const WebAuthnChallenge = mongoose.model(
  "WebAuthnChallenge",
  webAuthnChallengeSchema,
);
