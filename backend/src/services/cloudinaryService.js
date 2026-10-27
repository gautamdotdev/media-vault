import { cloudinary } from "../config/cloudinary.js";

/**
 * Legacy buffer upload helper kept for compatibility.
 *
 * Destructive helpers were removed in v2: media is archived, never destroyed.
 * New code should use `cloudinaryClient` so the right storage account is used.
 */
export const uploadFileToCloudinary = (file, vaultId) =>
  new Promise((resolve, reject) => {
    const isVideo = String(file.mimetype).startsWith("video/");

    const uploadOptions = {
      resource_type: isVideo ? "video" : "image",
      folder: `media-vault/${vaultId}`,
      use_filename: true,
      unique_filename: true,
    };

    const stream = cloudinary.uploader.upload_stream(uploadOptions, (err, result) => {
      if (err || !result) {
        console.error("Cloudinary upload error:", err);
        return reject(new Error(err?.message || "Cloudinary upload failed"));
      }

      resolve({
        type: isVideo ? "video" : "image",
        name: file.originalname,
        size: `${(file.size / (1024 * 1024)).toFixed(1)} MB`,
        sizeBytes: file.size,
        date: new Date().toISOString(),
        starred: false,
        url: result.secure_url,
        duration: isVideo && result.duration ? `${Math.round(result.duration)}s` : undefined,
        cloudinaryPublicId: result.public_id,
        format: result.format || null,
        resourceType: result.resource_type || (isVideo ? "video" : "image"),
        width: result.width || null,
        height: result.height || null,
      });
    });

    stream.end(file.buffer);
  });
