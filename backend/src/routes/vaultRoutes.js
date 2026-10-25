import express from "express";
import {
  accessVault,
  batchSyncVaults,
  clearAllMedia,
  createVault,
  deleteMedia,
  destroyVault,
  getHealth,
  getVaultBySession,
  getVaultMedia,
  getVaults,
  getActivityLogs,
  recordClientActivity,
  toggleStar,
  updateVault,
  uploadMedia,
  updateShareSettings,
} from "../controllers/vaultController.js";
import { requireSession } from "../middleware/authMiddleware.js";
import { accessLimiter } from "../middleware/rateLimiters.js";
import { validate } from "../middleware/validate.js";
import {
  accessVaultSchema,
  activityLogQuerySchema,
  batchSyncSchema,
  clientActivitySchema,
  createVaultSchema,
  deleteMediaSchema,
  getMediaQuerySchema,
  getVaultsQuerySchema,
  shareSettingsSchema,
  toggleStarParams,
  updateVaultSchema,
  uploadMediaSchema,
  vaultIdParams,
} from "../schemas/vaultSchemas.js";

const router = express.Router();

router.get("/health", getHealth);
router.get(
  "/vaults",
  validate({ query: getVaultsQuerySchema }),
  requireSession,
  getVaults,
);

router.post("/vaults", validate({ body: createVaultSchema }), createVault);
// Static paths must come BEFORE wildcard /:vaultId routes
router.post(
  "/vaults/access",
  accessLimiter,
  validate({ body: accessVaultSchema }),
  accessVault,
);
router.post(
  "/vaults/batch-sync",
  validate({ body: batchSyncSchema }),
  requireSession,
  batchSyncVaults,
);

// Authenticated vault routes
router.get(
  "/vaults/:vaultId",
  validate({ params: vaultIdParams }),
  requireSession,
  getVaultBySession,
);
router.put(
  "/vaults/:vaultId",
  validate({ params: vaultIdParams, body: updateVaultSchema }),
  requireSession,
  updateVault,
);
router.post(
  "/vaults/:vaultId/media",
  validate({ params: vaultIdParams, body: uploadMediaSchema }),
  requireSession,
  uploadMedia,
);
router.get(
  "/vaults/:vaultId/media",
  validate({ params: vaultIdParams, query: getMediaQuerySchema }),
  requireSession,
  getVaultMedia,
);
router.get(
  "/vaults/:vaultId/logs",
  validate({ params: vaultIdParams, query: activityLogQuerySchema }),
  requireSession,
  getActivityLogs,
);
router.post(
  "/vaults/:vaultId/logs",
  validate({ params: vaultIdParams, body: clientActivitySchema }),
  requireSession,
  recordClientActivity,
);
router.patch(
  "/vaults/:vaultId/media/:mediaId/star",
  validate({ params: toggleStarParams }),
  requireSession,
  toggleStar,
);
router.delete(
  "/vaults/:vaultId/media",
  validate({ params: vaultIdParams, body: deleteMediaSchema }),
  requireSession,
  deleteMedia,
);
router.delete(
  "/vaults/:vaultId/all-media",
  validate({ params: vaultIdParams }),
  requireSession,
  clearAllMedia,
);
router.delete(
  "/vaults/:vaultId",
  validate({ params: vaultIdParams }),
  requireSession,
  destroyVault,
);
router.post(
  "/vaults/:vaultId/share",
  validate({ params: vaultIdParams, body: shareSettingsSchema }),
  requireSession,
  updateShareSettings,
);

export { router as vaultRoutes };
