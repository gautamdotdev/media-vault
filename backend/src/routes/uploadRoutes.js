import express from "express";
import {
  getUploadSignature,
  deleteUpload,
} from "../controllers/uploadController.js";

const router = express.Router();

// POST /api/uploads/sign  — get a signed upload token for Cloudinary direct upload
router.post("/sign", getUploadSignature);

// DELETE /api/uploads/:publicId — delete a Cloudinary asset by publicId
router.delete("/:publicId", deleteUpload);

export { router as uploadRoutes };
