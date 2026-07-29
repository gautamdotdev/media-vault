import { BiometricCredential } from "../models/BiometricCredential.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import crypto from "crypto";

// Helper to generate device ID from various sources
function generateDeviceId(req) {
  const userAgent = req.headers["user-agent"] || "unknown";
  const hash = crypto.createHash("sha256").update(userAgent).digest("hex");
  return hash.substring(0, 16);
}

// @desc    Register biometric credential
// @route   POST /api/biometric/register
// @body    { credentialId, publicKey, attestationObject, deviceName }
export const registerBiometric = asyncHandler(async (req, res) => {
  const { credentialId, publicKey, attestationObject, deviceName } = req.body;

  if (!credentialId || !publicKey) {
    res.status(400);
    throw new Error("Credential ID and public key are required");
  }

  const deviceId = generateDeviceId(req);

  // Check if credential already exists
  const existingCredential = await BiometricCredential.findOne({
    credentialId,
  });

  if (existingCredential) {
    res.status(400);
    throw new Error("Biometric credential already registered");
  }

  // Create new credential
  const credential = await BiometricCredential.create({
    credentialId,
    deviceId,
    publicKey,
    attestationObject: attestationObject || null,
    deviceName: deviceName || "Unknown Device",
    signCount: 0,
    isActive: true,
  });

  res.status(201).json({
    success: true,
    message: "Biometric credential registered successfully",
    credential: {
      credentialId: credential.credentialId,
      deviceName: credential.deviceName,
      registeredAt: credential.createdAt,
    },
  });
});

// @desc    Verify biometric credential (validate challenge response)
// @route   POST /api/biometric/verify
// @body    { credentialId, assertionData, signature }
export const verifyBiometric = asyncHandler(async (req, res) => {
  const { credentialId, signature } = req.body;

  if (!credentialId) {
    res.status(400);
    throw new Error("Credential ID is required");
  }

  // Find the credential
  const credential = await BiometricCredential.findOne({
    credentialId,
    isActive: true,
  });

  if (!credential) {
    res.status(401);
    throw new Error("Biometric credential not found or inactive");
  }

  // For client-side verification, we just validate that the credential exists
  // and return a verification token
  // In production, you would validate the signature against the stored public key

  // Update last verified timestamp
  credential.lastVerified = new Date();
  await credential.save();

  // Generate a short-lived verification token
  const verificationToken = crypto
    .randomBytes(32)
    .toString("hex")
    .substring(0, 16);
  const tokenExpiry = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes

  res.json({
    success: true,
    message: "Biometric verification successful",
    token: verificationToken,
    expiresAt: tokenExpiry,
    credential: {
      credentialId: credential.credentialId,
      deviceName: credential.deviceName,
      lastVerified: credential.lastVerified,
    },
  });
});

// @desc    Get biometric status
// @route   GET /api/biometric/status
export const getBiometricStatus = asyncHandler(async (req, res) => {
  const deviceId = generateDeviceId(req);

  // Find credentials for this device
  const credentials = await BiometricCredential.find({
    deviceId,
    isActive: true,
  });

  const isRegistered = credentials.length > 0;

  res.json({
    success: true,
    biometric: {
      isRegistered,
      credentialCount: credentials.length,
      credentials: credentials.map((c) => ({
        credentialId: c.credentialId,
        deviceName: c.deviceName,
        registeredAt: c.createdAt,
        lastVerified: c.lastVerified,
      })),
    },
  });
});

// @desc    Clear biometric registration
// @route   DELETE /api/biometric/:credentialId
export const clearBiometric = asyncHandler(async (req, res) => {
  const { credentialId } = req.params;

  if (!credentialId) {
    res.status(400);
    throw new Error("Credential ID is required");
  }

  const credential = await BiometricCredential.findOneAndDelete({
    credentialId,
  });

  if (!credential) {
    res.status(404);
    throw new Error("Biometric credential not found");
  }

  res.json({
    success: true,
    message: "Biometric credential removed successfully",
  });
});

// @desc    Clear all biometric credentials for device
// @route   DELETE /api/biometric
export const clearAllBiometric = asyncHandler(async (req, res) => {
  const deviceId = generateDeviceId(req);

  const result = await BiometricCredential.deleteMany({ deviceId });

  res.json({
    success: true,
    message: "All biometric credentials removed",
    deletedCount: result.deletedCount,
  });
});
