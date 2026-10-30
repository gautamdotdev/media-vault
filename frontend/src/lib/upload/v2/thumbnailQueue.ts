import PQueue from "p-queue";
import { decodeHeicLosslessly, isHeicFile } from "../mediaProcessing";
import { deviceProfile } from "./deviceProfile";

/**
 * Thumbnail generation is intentionally separate from the upload queues. Video
 * frame extraction and image decoding are CPU-heavy; doing them in a small,
 * dedicated queue keeps the upload progress smooth on low-end devices.
 */
const queue = new PQueue({ concurrency: deviceProfile.thumbnailConcurrency });

const THUMB_SIZE = 128;
/** Decode target before cropping; keeps a 12MP photo from filling memory. */
const DECODE_MAX = THUMB_SIZE * 3;

function canvasThumb(source: CanvasImageSource, width: number, height: number): string | null {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = THUMB_SIZE;
    canvas.height = THUMB_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    const scale = Math.max(THUMB_SIZE / Math.max(width, 1), THUMB_SIZE / Math.max(height, 1));
    const drawWidth = Math.max(1, width * scale);
    const drawHeight = Math.max(1, height * scale);
    ctx.drawImage(source, (THUMB_SIZE - drawWidth) / 2, (THUMB_SIZE - drawHeight) / 2, drawWidth, drawHeight);
    return canvas.toDataURL("image/jpeg", 0.72);
  } catch {
    return null;
  }
}

/**
 * Decode straight to a small bitmap when the browser supports it. `new Image()`
 * decodes the full-resolution file on the main thread, which is what made
 * selecting 50 photos stall the tab.
 */
async function imageThumbnail(file: File): Promise<string | null> {
  // Chrome/Firefox cannot decode HEIC, so decode it losslessly to PNG first.
  if (isHeicFile(file)) {
    file = await decodeHeicLosslessly(file);
  }

  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, {
        resizeWidth: DECODE_MAX,
        resizeQuality: "low",
      });
      const thumb = canvasThumb(bitmap, bitmap.width, bitmap.height);
      bitmap.close?.();
      if (thumb) return thumb;
    } catch {
      // Fall through to the <img> path (Safari/older engines).
    }
  }

  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      resolve(canvasThumb(image, image.naturalWidth, image.naturalHeight));
      URL.revokeObjectURL(url);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    image.src = url;
  });
}

function videoThumbnail(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.muted = true;
    video.preload = "metadata";
    video.playsInline = true;

    let settled = false;
    const finish = (value: string | null) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      resolve(value);
    };

    video.addEventListener("loadedmetadata", () => {
      try {
        video.currentTime = Math.min(1, Math.max(0.1, (video.duration || 1) * 0.1));
      } catch {
        finish(null);
      }
    });
    video.addEventListener("seeked", () => {
      finish(canvasThumb(video, video.videoWidth, video.videoHeight));
    });
    video.addEventListener("error", () => finish(null));
    video.src = url;
  });
}

export function queueThumbnail(file: File): Promise<string | null> {
  if (typeof document === "undefined") return Promise.resolve(null);

  const work = () => {
    if (file.type.startsWith("video/")) return videoThumbnail(file);
    if (file.type.startsWith("image/")) return imageThumbnail(file);
    return Promise.resolve(null);
  };

  return queue.add(work).then((result) => result ?? null);
}

export function thumbnailQueueStats() {
  return { pending: queue.pending, size: queue.size };
}
