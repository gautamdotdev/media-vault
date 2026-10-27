import express from "express";
import {
  cancelUploadJob,
  completeUploadJob,
  createUploadJobs,
  failUploadJob,
  getUploadJob,
  getUploadJobs,
  reassignUploadJob,
  reconcileUploadJobs,
  reportUploadProgress,
  signUploadJob,
} from "../controllers/uploadJobController.js";
import { requireSession } from "../middleware/authMiddleware.js";
import { uploadJobLimiter } from "../middleware/vaultRateLimiter.js";
import { validate } from "../middleware/validate.js";
import {
  createJobsSchema,
  failJobSchema,
  jobIdParams,
  listJobsQuerySchema,
  progressSchema,
  reconcileSchema,
} from "../schemas/uploadJobSchemas.js";

const router = express.Router();

router.use(requireSession);
router.use(uploadJobLimiter);

router.post("/", validate({ body: createJobsSchema }), createUploadJobs);
router.get("/", validate({ query: listJobsQuerySchema }), getUploadJobs);
router.post("/reconcile", validate({ body: reconcileSchema }), reconcileUploadJobs);
router.get("/:jobId", validate({ params: jobIdParams }), getUploadJob);
router.post("/:jobId/sign", validate({ params: jobIdParams }), signUploadJob);
router.patch(
  "/:jobId/progress",
  validate({ params: jobIdParams, body: progressSchema }),
  reportUploadProgress,
);
router.post("/:jobId/complete", validate({ params: jobIdParams }), completeUploadJob);
router.post(
  "/:jobId/fail",
  validate({ params: jobIdParams, body: failJobSchema }),
  failUploadJob,
);
router.post("/:jobId/reassign", validate({ params: jobIdParams }), reassignUploadJob);
router.delete("/:jobId", validate({ params: jobIdParams }), cancelUploadJob);

export { router as uploadJobRoutes };
