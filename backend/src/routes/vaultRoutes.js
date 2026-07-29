import express from "express";
import multer from "multer";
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
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 500 * 1024 * 1024 },
});

router.get("/health", getHealth);
router.get("/vaults", getVaults);
router.post("/vaults", createVault);
router.post("/vaults/access", accessVault);
router.put("/vaults/:vaultId", updateVault);
router.post("/vaults/:vaultId/media", upload.array("files"), uploadMedia);
router.get("/vaults/:vaultId/media", getVaultMedia);
router.patch("/vaults/:vaultId/media/:mediaId/star", toggleStar);
router.delete("/vaults/:vaultId/media", deleteMedia);
router.delete("/vaults/:vaultId/all-media", clearAllMedia);
router.delete("/vaults/:vaultId", destroyVault);
router.post("/vaults/:vaultId/share", updateShareSettings);
router.get("/public/vault/:shareCode", getSharedVault);
router.get("/public/vault/:shareCode/media", getSharedVaultMedia);
router.post("/vaults/batch-sync", batchSyncVaults);

export { router as vaultRoutes };
