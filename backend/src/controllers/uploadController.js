import { v2 as cloudinary } from "cloudinary";
import { asyncHandler } from "../utils/asyncHandler.js";
import crypto from "crypto";
import dotenv from "dotenv";

dotenv.config();

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const ALLOWED_FOLDERS = ["vaults", "shared"];

function validateFolder(folder) {
  if (!folder || !ALLOWED_FOLDERS.includes(folder)) {
    return "vaults";
  }
  return folder;
}

function generateSignature(params, apiSecret) {
  const sortedKeys = Object.keys(params).sort();
  const signatureString = sortedKeys
    .map((key) => `${key}=${params[key]}`)
    .join("&");
  return crypto
    .createHmac("sha1", apiSecret)
    .update(signatureString)
    .digest("hex");
}

// @desc    Get signed upload parameters for Cloudinary
// @route   POST /api/uploads/sign
export const getUploadSignature = asyncHandler(async (req, res) => {
  const { folder = "vaults", resourceType = "auto" } = req.body;

  const validatedFolder = validateFolder(folder);
  const timestamp = Math.floor(Date.now() / 1000);
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  const params = {
    timestamp,
    folder: validatedFolder,
    resource_type: resourceType,
    quality: "auto",
    fetch_format: "auto",
  };

  // Generate signature
  const sortedParams = Object.keys(params)
    .sort()
    .reduce((acc, key) => {
      acc[key] = params[key];
      return acc;
    }, {});

  const signature = generateSignature(sortedParams, apiSecret);

  res.json({
    success: true,
    signature,
    timestamp,
    api_key: process.env.CLOUDINARY_API_KEY,
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    folder: validatedFolder,
    resource_type: resourceType,
  });
});

// @desc    Delete media from Cloudinary
// @route   DELETE /api/uploads/:publicId
export const deleteUpload = asyncHandler(async (req, res) => {
  const { publicId } = req.params;
  const { resourceType = "image" } = req.query;

  if (!publicId) {
    res.status(400);
    throw new Error("Public ID is required");
  }

  const result = await cloudinary.uploader.destroy(publicId, {
    resource_type: resourceType,
  });

  res.json({
    success: true,
    result,
  });
});