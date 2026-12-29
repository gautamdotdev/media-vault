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

router.post(
  "/sign",
  requireSession,
  sensitiveLimiter,
  validate({ body: uploadSignatureSchema }),
  getUploadSignature,
);
router.post(
  "/sign-chunk",
  requireSession,
  sensitiveLimiter,
  validate({ body: chunkSignatureSchema }),
  getChunkedUploadSignature,
);
router.post(
  "/complete-chunked",
  requireSession,
  sensitiveLimiter,
  validate({ body: completeChunkedSchema }),
  completeChunkedUpload,
);
router.post(
  "/delete",
  requireSession,
  sensitiveLimiter,
  validate({ body: deleteUploadSchema }),
  deleteUpload,
);

export { router as uploadRoutes };
