import express from "express";
import {
  accessVault,
  batchSyncVaults,
  clearAllMedia,
  clearTrash,
  createFolder,
  createVault,
  deleteFolder,
  deleteMedia,
  deleteTrashNow,
  destroyVault,
  getHealth,
  getTrash,
  getVaultBySession,
  getVaultMedia,
  getVaults,
  getActivityLogs,
  listFolders,
  moveMediaToFolder,
  recordClientActivity,
  requestEmailRecovery,
  restoreTrashItems,
  setRecoveryEmail,
  toggleStar,
  updateDestructionSchedule,
  updateFolder,
  updateVault,
  uploadMedia,
  updateShareSettings,
  verifyEmailRecovery,
} from "../controllers/vaultController.js";
import { requireSession } from "../middleware/authMiddleware.js";
import { accessLimiter } from "../middleware/rateLimiters.js";
import { vaultLimiter } from "../middleware/vaultRateLimiter.js";
import { validate } from "../middleware/validate.js";
import {
  accessVaultSchema,
  activityLogQuerySchema,
  batchSyncSchema,
  clientActivitySchema,
  createVaultSchema,
  deleteMediaSchema,
  destructionScheduleSchema,
  folderNameSchema,
  folderParams,
  folderUpdateSchema,
  getMediaQuerySchema,
  getVaultsQuerySchema,
  moveMediaFolderSchema,
  recoveryEmailSchema,
  recoveryRequestSchema,
  recoveryVerifySchema,
  shareSettingsSchema,
  toggleStarParams,
  trashIdsSchema,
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
  vaultLimiter,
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
  vaultLimiter,
  batchSyncVaults,
);
router.post(
  "/vaults/recovery/request",
  accessLimiter,
  validate({ body: recoveryRequestSchema }),
  requestEmailRecovery,
);
router.post(
  "/vaults/recovery/verify",
  accessLimiter,
  validate({ body: recoveryVerifySchema }),
  verifyEmailRecovery,
);

// Authenticated vault routes
router.get(
  "/vaults/:vaultId",
  validate({ params: vaultIdParams }),
  requireSession,
  vaultLimiter,
  getVaultBySession,
);
router.put(
  "/vaults/:vaultId",
  validate({ params: vaultIdParams, body: updateVaultSchema }),
  requireSession,
  vaultLimiter,
  updateVault,
);
router.post(
  "/vaults/:vaultId/media",
  validate({ params: vaultIdParams, body: uploadMediaSchema }),
  requireSession,
  vaultLimiter,
  uploadMedia,
);
router.get(
  "/vaults/:vaultId/media",
  validate({ params: vaultIdParams, query: getMediaQuerySchema }),
  requireSession,
  vaultLimiter,
  getVaultMedia,
);
router.get(
  "/vaults/:vaultId/logs",
  validate({ params: vaultIdParams, query: activityLogQuerySchema }),
  requireSession,
  vaultLimiter,
  getActivityLogs,
);
router.post(
  "/vaults/:vaultId/logs",
  validate({ params: vaultIdParams, body: clientActivitySchema }),
  requireSession,
  vaultLimiter,
  recordClientActivity,
);
router.patch(
  "/vaults/:vaultId/media/:mediaId/star",
  validate({ params: toggleStarParams }),
  requireSession,
  vaultLimiter,
  toggleStar,
);
router.patch(
  "/vaults/:vaultId/media/folder",
  validate({ params: vaultIdParams, body: moveMediaFolderSchema }),
  requireSession,
  vaultLimiter,
  moveMediaToFolder,
);
router.delete(
  "/vaults/:vaultId/media",
  validate({ params: vaultIdParams, body: deleteMediaSchema }),
  requireSession,
  vaultLimiter,
  deleteMedia,
);
router.delete(
  "/vaults/:vaultId/all-media",
  validate({ params: vaultIdParams }),
  requireSession,
  vaultLimiter,
  clearAllMedia,
);
// Folders
router.get(
  "/vaults/:vaultId/folders",
  validate({ params: vaultIdParams }),
  requireSession,
  vaultLimiter,
  listFolders,
);
router.post(
  "/vaults/:vaultId/folders",
  validate({ params: vaultIdParams, body: folderNameSchema }),
  requireSession,
  vaultLimiter,
  createFolder,
);
router.patch(
  "/vaults/:vaultId/folders/:folderId",
  validate({ params: folderParams, body: folderUpdateSchema }),
  requireSession,
  vaultLimiter,
  updateFolder,
);
router.delete(
  "/vaults/:vaultId/folders/:folderId",
  validate({ params: folderParams }),
  requireSession,
  vaultLimiter,
  deleteFolder,
);
// Trash
router.get(
  "/vaults/:vaultId/trash",
  validate({ params: vaultIdParams }),
  requireSession,
  vaultLimiter,
  getTrash,
);
router.post(
  "/vaults/:vaultId/trash/restore",
  validate({ params: vaultIdParams, body: trashIdsSchema }),
  requireSession,
  vaultLimiter,
  restoreTrashItems,
);
router.post(
  "/vaults/:vaultId/trash/delete-now",
  validate({ params: vaultIdParams, body: trashIdsSchema }),
  requireSession,
  vaultLimiter,
  deleteTrashNow,
);
router.delete(
  "/vaults/:vaultId/trash",
  validate({ params: vaultIdParams }),
  requireSession,
  vaultLimiter,
  clearTrash,
);
// Recovery email + scheduled destruction
router.put(
  "/vaults/:vaultId/recovery-email",
  validate({ params: vaultIdParams, body: recoveryEmailSchema }),
  requireSession,
  vaultLimiter,
  setRecoveryEmail,
);
router.put(
  "/vaults/:vaultId/destruction-schedule",
  validate({ params: vaultIdParams, body: destructionScheduleSchema }),
  requireSession,
  vaultLimiter,
  updateDestructionSchedule,
);
router.delete(
  "/vaults/:vaultId",
  validate({ params: vaultIdParams }),
  requireSession,
  vaultLimiter,
  destroyVault,
);
router.post(
  "/vaults/:vaultId/share",
  validate({ params: vaultIdParams, body: shareSettingsSchema }),
  requireSession,
  vaultLimiter,
  updateShareSettings,
);

export { router as vaultRoutes };
