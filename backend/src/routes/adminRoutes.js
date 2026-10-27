import express from "express";
import {
  approveArchiveRequest,
  cancelStorageMigration,
  cancelUploadJob,
  cleanupDb,
  createStorageAccount,
  destroyVault,
  getArchiveAccess,
  getArchiveItem,
  getAudit,
  getDbStats,
  getHealth,
  getOverview,
  getStorageAccounts,
  getStorageSettings,
  getVault,
  listArchive,
  listArchiveGrants,
  listArchiveRequests,
  listJobs,
  listMigrations,
  listVaults,
  pinVaultStorage,
  refreshStorageUsage,
  rejectArchiveRequest,
  restoreArchiveItem,
  retireStorageAccount,
  revokeArchiveGrant,
  rotateStorageCredentials,
  runStorageMigration,
  runSweep,
  startStorageMigration,
  testStorageAccount,
  updateStorageAccount,
  updateStorageSettings,
} from "../controllers/adminController.js";
import {
  login,
  logout,
  me,
  reauth,
  refresh,
} from "../controllers/adminAuthController.js";
import { requireAdmin, requireAdminReauth } from "../middleware/adminAuthMiddleware.js";
import { adminLimiter } from "../middleware/vaultRateLimiter.js";
import { validate } from "../middleware/validate.js";
import {
  adminAccountCreateSchema,
  adminAccountKeyParams,
  adminAccountUpdateSchema,
  adminArchiveDecisionSchema,
  adminArchiveIdParams,
  adminArchiveQuerySchema,
  adminArchiveRequestParams,
  adminArchiveRequestQuerySchema,
  adminAuditQuerySchema,
  adminGrantListQuerySchema,
  adminGrantParams,
  adminJobParams,
  adminJobQuerySchema,
  adminLoginSchema,
  adminMigrationParams,
  adminMigrationSchema,
  adminReauthSchema,
  adminRotateSchema,
  adminStorageSettingsSchema,
  adminVaultParams,
  adminVaultPinSchema,
  adminVaultQuerySchema,
} from "../schemas/adminSchemas.js";

const router = express.Router();

// Public (rate-limited) admin authentication.
router.post("/auth/login", adminLimiter, validate({ body: adminLoginSchema }), login);

// Everything below requires a live, server-tracked admin session.
router.use(requireAdmin);

router.post("/auth/reauth", validate({ body: adminReauthSchema }), reauth);
router.post("/auth/refresh", refresh);
router.post("/auth/logout", logout);
router.get("/auth/me", me);

router.get("/overview", getOverview);
router.get("/health", getHealth);

// Storage pool
router.get("/storage/accounts", getStorageAccounts);
router.post(
  "/storage/accounts",
  requireAdminReauth,
  validate({ body: adminAccountCreateSchema }),
  createStorageAccount,
);
router.patch(
  "/storage/accounts/:key",
  requireAdminReauth,
  validate({ params: adminAccountKeyParams, body: adminAccountUpdateSchema }),
  updateStorageAccount,
);
router.delete(
  "/storage/accounts/:key",
  requireAdminReauth,
  validate({ params: adminAccountKeyParams }),
  retireStorageAccount,
);
router.post(
  "/storage/accounts/:key/rotate",
  requireAdminReauth,
  validate({ params: adminAccountKeyParams, body: adminRotateSchema }),
  rotateStorageCredentials,
);
router.post(
  "/storage/accounts/:key/test",
  validate({ params: adminAccountKeyParams }),
  testStorageAccount,
);
router.post(
  "/storage/accounts/:key/refresh-usage",
  validate({ params: adminAccountKeyParams }),
  refreshStorageUsage,
);

router.get("/storage/settings", getStorageSettings);
router.patch(
  "/storage/settings",
  requireAdminReauth,
  validate({ body: adminStorageSettingsSchema }),
  updateStorageSettings,
);

router.get("/storage/migrations", listMigrations);
router.post(
  "/storage/migrations",
  requireAdminReauth,
  validate({ body: adminMigrationSchema }),
  startStorageMigration,
);
router.post(
  "/storage/migrations/:migrationId/run",
  validate({ params: adminMigrationParams }),
  runStorageMigration,
);
router.delete(
  "/storage/migrations/:migrationId",
  requireAdminReauth,
  validate({ params: adminMigrationParams }),
  cancelStorageMigration,
);

// Vaults
router.get("/vaults", validate({ query: adminVaultQuerySchema }), listVaults);
router.get("/vaults/:vaultId", validate({ params: adminVaultParams }), getVault);
router.patch(
  "/vaults/:vaultId/pin",
  requireAdminReauth,
  validate({ params: adminVaultParams, body: adminVaultPinSchema }),
  pinVaultStorage,
);
router.delete(
  "/vaults/:vaultId",
  requireAdminReauth,
  validate({ params: adminVaultParams }),
  destroyVault,
);

// Archive
router.get("/archive", validate({ query: adminArchiveQuerySchema }), listArchive);
router.get(
  "/archive/:archivedId",
  validate({ params: adminArchiveIdParams }),
  getArchiveItem,
);
router.get(
  "/archive/:archivedId/access",
  validate({ params: adminArchiveIdParams }),
  getArchiveAccess,
);
router.post(
  "/archive/:archivedId/restore",
  requireAdminReauth,
  validate({ params: adminArchiveIdParams }),
  restoreArchiveItem,
);

router.get(
  "/archive-requests",
  validate({ query: adminArchiveRequestQuerySchema }),
  listArchiveRequests,
);
router.post(
  "/archive-requests/:requestId/approve",
  requireAdminReauth,
  validate({ params: adminArchiveRequestParams, body: adminArchiveDecisionSchema }),
  approveArchiveRequest,
);
router.post(
  "/archive-requests/:requestId/reject",
  requireAdminReauth,
  validate({ params: adminArchiveRequestParams }),
  rejectArchiveRequest,
);

router.get("/archive-grants", validate({ query: adminGrantListQuerySchema }), listArchiveGrants);
router.delete(
  "/archive-grants/:grantId",
  requireAdminReauth,
  validate({ params: adminGrantParams }),
  revokeArchiveGrant,
);

// Upload jobs + maintenance
router.get("/jobs", validate({ query: adminJobQuerySchema }), listJobs);
router.delete(
  "/jobs/:jobId",
  requireAdminReauth,
  validate({ params: adminJobParams }),
  cancelUploadJob,
);
router.post("/sweep", runSweep);

// Database + audit
router.get("/db-stats", getDbStats);
router.post("/db-cleanup", requireAdminReauth, cleanupDb);
router.get("/audit", validate({ query: adminAuditQuerySchema }), getAudit);

export { router as adminRoutes };
