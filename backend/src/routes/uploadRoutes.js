import express from "express";
import {
  getUploadSignature,
  getChunkedUploadSignature,
  completeChunkedUpload,
  deleteUpload,
} from "../controllers/uploadController.js";
import { requireSession } from "../middleware/authMiddleware.js";
import { sensitiveLimiter } from "../middleware/rateLimiters.js";
import { validate } from "../middleware/validate.js";
import {
  chunkSignatureSchema,
  completeChunkedSchema,
  deleteUploadSchema,
  uploadSignatureSchema,
} from "../schemas/vaultSchemas.js";

const router = express.Router();

router.use(sensitiveLimiter);

router.post(
  "/sign",
  validate({ body: uploadSignatureSchema }),
  requireSession,
  getUploadSignature,
);
router.post(
  "/sign-chunk",
  validate({ body: chunkSignatureSchema }),
  requireSession,
  getChunkedUploadSignature,
);
router.post(
  "/complete-chunked",
  validate({ body: completeChunkedSchema }),
  requireSession,
  completeChunkedUpload,
);
router.post(
  "/delete",
  validate({ body: deleteUploadSchema }),
  requireSession,
  deleteUpload,
);

export { router as uploadRoutes };
