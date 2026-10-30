import * as Compression from "browser-image-compression";
import heic2any from "heic2any";

/**
 * Client-side media preparation shared by both upload pipelines.
 *
 * Two modes are supported:
 *  - Optimized (default): photos are re-encoded to WebP for fast uploads. The
 *    quality floor is deliberately high (0.92 initial, 4096 px ceiling) so the
 *    result is visually indistinguishable for normal phone/camera photos. HEIC
 *    is decoded to PNG first, which is lossless, so the only lossy step is the
 *    final WebP encode instead of HEIC → JPEG → WebP.
 *  - Original: the file is returned byte-for-byte. Nothing is converted,
 *    resized, renamed or re-encoded. This backs the "Original quality" toggle.
 */

const MAX_OUTPUT_MB = 6;
const MAX_DIMENSION = 4096;
const INITIAL_QUALITY = 0.92;
const PNG_INITIAL_QUALITY = 0.96;
/** Files this small are already fine; re-encoding them only removes quality. */
const MIN_BYTES_TO_OPTIMIZE = 512 * 1024;
/** Formats that are already efficient/animated; canvas re-encoding would hurt. */
const PASSTHROUGH_TYPES = new Set(["image/gif", "image/svg+xml", "image/avif"]);
const HEIC_NAME_RE = /\.(heic|heif)$/i;
const HEIC_MIME_RE = /^image\/hei[cf]$/i;

export interface ImageProcessingOptions {
  /**
   * Upload the untouched original bytes: no compression, no resizing and no
   * format conversion (including HEIC). Used by the "Original quality" toggle.
   */
  preserveOriginal?: boolean;
}

export function isHeicFile(file: File): boolean {
  return HEIC_MIME_RE.test(file.type) || HEIC_NAME_RE.test(file.name);
}

function renameExtension(name: string, extension: string): string {
  return /\.[^./\\]+$/.test(name)
    ? name.replace(/\.[^./\\]+$/, `.${extension}`)
    : `${name}.${extension}`;
}

/**
 * Decode HEIC/HEIF to PNG. PNG is lossless, so the decoded pixels reach the
 * next encoder unchanged (a HEIC → JPEG step at quality 0.8 used to soften
 * every photo before compression even started).
 */
export async function decodeHeicLosslessly(file: File): Promise<File> {
  if (!isHeicFile(file)) return file;

  try {
    const converted = await heic2any({ blob: file, toType: "image/png" });
    const blob = Array.isArray(converted) ? converted[0] : converted;
    return new File([blob], renameExtension(file.name, "png"), {
      type: "image/png",
      lastModified: file.lastModified,
    });
  } catch (error) {
    // Cloudinary can store HEIC/HEIF bytes as-is, so keep the original file
    // instead of failing the upload on browsers without a decoder.
    console.warn("HEIC conversion failed; uploading the original file", error);
    return file;
  }
}

/**
 * Optimize a photo for upload, or return the original file when
 * `preserveOriginal` is set.
 */
export async function compressImage(
  file: File,
  options: ImageProcessingOptions = {},
): Promise<File> {
  if (options.preserveOriginal) return file;
  if (!file.type.startsWith("image/")) return file;
  if (PASSTHROUGH_TYPES.has(file.type)) return file;

  const source = isHeicFile(file) ? await decodeHeicLosslessly(file) : file;
  // Decoding can fail on unsupported browsers; those files are uploaded as-is.
  if (isHeicFile(source)) return source;
  if (source.size <= MIN_BYTES_TO_OPTIMIZE) return source;

  try {
    const optimized = await Compression.default(source, {
      maxSizeMB: MAX_OUTPUT_MB,
      maxWidthOrHeight: MAX_DIMENSION,
      useWebWorker: true,
      fileType: "image/webp",
      initialQuality: source.type === "image/png" ? PNG_INITIAL_QUALITY : INITIAL_QUALITY,
      // Fewer quality drops while still honouring maxSizeMB.
      maxIteration: 4,
    });

    // Never ship a "compressed" file that is bigger or has fewer pixels than
    // the source. Keeping the source is always the safer quality trade-off.
    if (!optimized || optimized.size >= source.size) return source;

    return new File([optimized], renameExtension(source.name, "webp"), {
      type: "image/webp",
      lastModified: file.lastModified,
    });
  } catch (error) {
    console.warn("Image optimization failed; uploading the original", error);
    return source;
  }
}
