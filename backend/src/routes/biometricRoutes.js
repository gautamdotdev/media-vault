import express from "express";
import {
  beginAuthentication,
  beginRegistration,
  deleteCredential,
  disableBiometric,
  finishAuthentication,
  finishRegistration,
  getBiometricStatus,
  recoverWithCode,
  regenerateRecoveryCodes,
} from "../controllers/biometricController.js";
import {
  requirePendingBiometric,
  requireSession,
} from "../middleware/authMiddleware.js";
import { sensitiveLimiter } from "../middleware/rateLimiters.js";
import { validate } from "../middleware/validate.js";
import {
  credentialParams,
  recoveryCodeSchema,
  webauthnVerifySchema,
} from "../schemas/vaultSchemas.js";

const router = express.Router();

// Registration (requires a full session, e.g. right after vault creation)
router.post("/register/options", requireSession, sensitiveLimiter, beginRegistration);
router.post(
  "/register/verify",
  requireSession,
  sensitiveLimiter,
  validate({ body: webauthnVerifySchema }),
  finishRegistration,
);

// Authentication (requires the short-lived token issued after password check)
router.post("/authenticate/options", requirePendingBiometric, sensitiveLimiter, beginAuthentication);
router.post(
  "/authenticate/verify",
  requirePendingBiometric,
  sensitiveLimiter,
  validate({ body: webauthnVerifySchema }),
  finishAuthentication,
);

// One-time recovery code, also gated behind the password step
router.post(
  "/recover",
  requirePendingBiometric,
  sensitiveLimiter,
  validate({ body: recoveryCodeSchema }),
  recoverWithCode,
);

// Device + recovery management
router.get("/status", requireSession, sensitiveLimiter, getBiometricStatus);
router.post("/recovery-codes", requireSession, sensitiveLimiter, regenerateRecoveryCodes);
router.delete("/", requireSession, sensitiveLimiter, disableBiometric);
router.delete(
  "/credentials/:credentialId",
  requireSession,
  sensitiveLimiter,
  validate({ params: credentialParams }),
  deleteCredential,
);

export { router as biometricRoutes };
