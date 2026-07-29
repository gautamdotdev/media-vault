import express from "express";
import {
  accessVault,
  batchSyncVaults,
  clearAllMedia,
  createVault,
  deleteMedia,
  destroyVault,
  getHealth,
  getSharedVault,
  getSharedVaultMedia,
  getVaultMedia,
  getVaults,
  toggleStar,
  updateVault,
  uploadMedia,
  updateShareSettings,
} from "../controllers/vaultController.js";

const router = express.Router();

router.get("/health", getHealth);
router.get("/vaults", getVaults);
router.post("/vaults", createVault);
// Static paths must come BEFORE wildcard /:vaultId routes
router.post("/vaults/access", accessVault);
router.post("/vaults/batch-sync", batchSyncVaults);
// Wildcard vault routes
router.put("/vaults/:vaultId", updateVault);
router.post("/vaults/:vaultId/media", uploadMedia);
router.get("/vaults/:vaultId/media", getVaultMedia);
router.patch("/vaults/:vaultId/media/:mediaId/star", toggleStar);
router.delete("/vaults/:vaultId/media", deleteMedia);
router.delete("/vaults/:vaultId/all-media", clearAllMedia);
router.delete("/vaults/:vaultId", destroyVault);
router.post("/vaults/:vaultId/share", updateShareSettings);
router.get("/public/vault/:shareCode", getSharedVault);
router.get("/public/vault/:shareCode/media", getSharedVaultMedia);

export { router as vaultRoutes };


