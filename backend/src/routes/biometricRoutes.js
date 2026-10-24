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

router.use(sensitiveLimiter);

// Registration (requires a full session, e.g. right after vault creation)
router.post("/register/options", requireSession, beginRegistration);
router.post(
  "/register/verify",
  validate({ body: webauthnVerifySchema }),
  requireSession,
  finishRegistration,
);

// Authentication (requires the short-lived token issued after password check)
router.post("/authenticate/options", requirePendingBiometric, beginAuthentication);
router.post(
  "/authenticate/verify",
  validate({ body: webauthnVerifySchema }),
  requirePendingBiometric,
  finishAuthentication,
);

// One-time recovery code, also gated behind the password step
router.post(
  "/recover",
  validate({ body: recoveryCodeSchema }),
  requirePendingBiometric,
  recoverWithCode,
);

// Device + recovery management
router.get("/status", requireSession, getBiometricStatus);
router.post("/recovery-codes", requireSession, regenerateRecoveryCodes);
router.delete("/", requireSession, disableBiometric);
router.delete(
  "/credentials/:credentialId",
  validate({ params: credentialParams }),
  requireSession,
  deleteCredential,
);

export { router as biometricRoutes };
