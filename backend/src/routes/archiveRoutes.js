import express from "express";
import {
  cancelArchiveRequest,
  createArchiveRequest,
  getArchiveItemAccess,
  getArchiveItems,
  getArchiveSummary,
  listArchiveGrants,
} from "../controllers/archiveController.js";
import { requireSession } from "../middleware/authMiddleware.js";
import { sensitiveLimiter } from "../middleware/rateLimiters.js";
import { validate } from "../middleware/validate.js";
import {
  archiveAccessQuerySchema,
  archiveListQuerySchema,
  archiveRequestParams,
  archiveRequestSchema,
  archivedMediaParams,
} from "../schemas/archiveSchemas.js";

const router = express.Router();

router.use(requireSession);
router.use(sensitiveLimiter);

router.get("/summary", getArchiveSummary);
router.get("/items", validate({ query: archiveListQuerySchema }), getArchiveItems);
router.get(
  "/items/:archivedId/access",
  validate({ params: archivedMediaParams, query: archiveAccessQuerySchema }),
  getArchiveItemAccess,
);
router.get("/grants", listArchiveGrants);
router.post("/requests", validate({ body: archiveRequestSchema }), createArchiveRequest);
router.delete(
  "/requests/:requestId",
  validate({ params: archiveRequestParams }),
  cancelArchiveRequest,
);

export { router as archiveRoutes };
