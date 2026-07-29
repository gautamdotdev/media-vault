import express from "express";
import {
  registerBiometric,
  verifyBiometric,
  getBiometricStatus,
  clearBiometric,
  clearAllBiometric,
} from "../controllers/biometricController.js";

const router = express.Router();

// Get biometric status
router.get("/status", getBiometricStatus);

// Register new biometric credential
router.post("/register", registerBiometric);

// Verify biometric credential
router.post("/verify", verifyBiometric);

// Clear specific biometric credential
router.delete("/:credentialId", clearBiometric);

// Clear all biometric credentials for this device
router.delete("/", clearAllBiometric);

export { router as biometricRoutes };
