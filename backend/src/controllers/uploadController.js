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

// Also accept the structured media-vault/<vaultId> pattern.
// This keeps legacy "vaults" working while enabling per-vault folders.
function validateFolder(folder) {
  if (!folder) return "media-vault/general";
  if (ALLOWED_FOLDERS.includes(folder)) return folder;
  // Allow media-vault/<VAULT-ID> e.g. "media-vault/VAULT-AB12-CD34"
  if (/^media-vault\/[A-Za-z0-9_-]+$/.test(folder)) return folder;
  return "media-vault/general";
}

// @desc    Get signed upload parameters for Cloudinary
// @route   POST /api/uploads/sign
export const getUploadSignature = asyncHandler(async (req, res) => {
  const { folder = "vaults", resourceType = "auto" } = req.body;

  const validatedFolder = validateFolder(folder);
  const timestamp = Math.floor(Date.now() / 1000);
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (!apiSecret || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_CLOUD_NAME) {
    res.status(500);
    throw new Error("Cloudinary environment variables are not configured");
  }

  // ⚠️  IMPORTANT: Only sign the params Cloudinary includes in its own string-to-sign.
  //   • resource_type is a URL path segment (/image/upload vs /video/upload) — excluded from sig
  //   • quality / fetch_format are eager-transformation params — excluded from sig
  //   The string-to-sign must EXACTLY match what Cloudinary computes server-side.
  const paramsToSign = {
    folder: validatedFolder,
    timestamp,
  };

  const sortedKeys = Object.keys(paramsToSign).sort();
  const stringToSign = sortedKeys
    .map((key) => `${key}=${paramsToSign[key]}`)
    .join("&");

  // Cloudinary signature spec: SHA1(sorted_param_string + api_secret)
  // This is a plain SHA-1 hash — NOT HMAC. The secret is appended to the string.
  const signature = crypto
    .createHash("sha1")
    .update(stringToSign + apiSecret)
    .digest("hex");

  // Dev logging — shows exactly what will be signed so mismatches are immediately visible
  if (process.env.NODE_ENV !== "production") {
    console.log("\x1b[36m[Upload/Sign]\x1b[0m String to sign :", `'${stringToSign}'`);
    console.log("\x1b[36m[Upload/Sign]\x1b[0m Signature       :", signature);
    console.log("\x1b[36m[Upload/Sign]\x1b[0m resource_type   :", resourceType, "(URL path, not signed)");
    console.log("\x1b[36m[Upload/Sign]\x1b[0m folder          :", validatedFolder);
    console.log("\x1b[36m[Upload/Sign]\x1b[0m timestamp       :", timestamp);
  }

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

  if (process.env.NODE_ENV !== "production") {
    console.log("\x1b[36m[Upload/Delete]\x1b[0m publicId     :", publicId);
    console.log("\x1b[36m[Upload/Delete]\x1b[0m resourceType :", resourceType);
  }

  const result = await cloudinary.uploader.destroy(publicId, {
    resource_type: resourceType,
  });

  if (process.env.NODE_ENV !== "production") {
    console.log("\x1b[36m[Upload/Delete]\x1b[0m Cloudinary result :", result);
  }

  res.json({
    success: true,
    result,
  });
});