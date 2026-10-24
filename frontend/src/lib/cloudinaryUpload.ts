import * as Compression from "browser-image-compression";
import { api, type UploadSignatureResponse } from "./api";
import {
  enqueueUpload,
  getQueueStats,
  clearQueues,
  formatBytes,
  type UploadProgress,
  type UploadResult,
  type UploadStage,
  type UploadTaskParams,
} from "./upload/uploadEngine";
import {
  clearQueuedUploads,
  getQueuedUploads,
  incrementQueuedUploadAttempts,
  persistQueuedUpload,
  queuedUploadToFile,
  removeQueuedUpload,
} from "./upload/offlineUploadStore";

const MAX_DIMENSION = 1920;

export type { UploadProgress, UploadStage, UploadResult };

export interface UploadedMedia {
  id: string;
  type: "image" | "video";
  name: string;
  size: string;
  date: string;
  url: string;
  public_id: string;
  duration?: string;
  cloudinaryPublicId: string;
}

export interface UploadProgressCallback {
  (fileIndex: number, stage: UploadStage, progress: UploadProgress): void;
}

export interface UploadBatchOptions {
  files: File[];
  vaultId: string;
  onProgress?: UploadProgressCallback;
  onFileComplete?: (media: UploadedMedia, fileIndex: number) => void | Promise<void>;
  signal?: AbortSignal;
}

export interface UploadBatchResult {
  media: UploadedMedia[];
  failed: Array<{ file: File; fileIndex: number; error: Error }>;
  aborted: boolean;
}

export async function compressImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") {
    return file;
  }

  try {
    const compressed = await Compression.default(file, {
      maxSizeMB: 1,
      maxWidthOrHeight: MAX_DIMENSION,
      useWebWorker: true,
      fileType: "image/webp",
      initialQuality: 0.8,
    });
    return new File([compressed], file.name.replace(/\.[^.]+$/, ".webp"), {
      type: "image/webp",
      lastModified: file.lastModified,
    });
  } catch (error) {
    console.warn("Image compression failed; uploading original", error);
    return file;
  }
}

function toTaskParams(response: UploadSignatureResponse): UploadTaskParams {
  return {
    signature: response.signature,
    timestamp: response.timestamp,
    api_key: response.api_key,
    cloud_name: response.cloud_name,
    folder: response.folder,
    resource_type: response.resource_type,
    public_id: response.public_id,
    chunked: response.chunked,
    chunk_size: response.chunk_size,
    total_chunks: response.total_chunks,
  };
}

async function uploadOne(
  file: File,
  vaultId: string,
  fileIndex: number,
  taskId: string,
  onProgress: UploadProgressCallback | undefined,
  signal: AbortSignal,
): Promise<UploadedMedia> {
  const isVideo = file.type.startsWith("video/");
  const resourceType = isVideo ? "video" : "image";

  onProgress?.(fileIndex, "preparing", {
    loaded: 0,
    total: file.size,
    percentage: 0,
  });

  const compressedFile = await compressImage(file);

  await persistQueuedUpload(compressedFile, vaultId, taskId);

  let baseParams: UploadTaskParams | null = null;

  const getParams = async (): Promise<UploadTaskParams> => {
    const response = await api.getUploadSignature({
      vaultId,
      fileName: compressedFile.name,
      fileSize: compressedFile.size,
      resourceType,
    });
    baseParams = toTaskParams(response);
    return baseParams;
  };

  const getChunkParams = async (
    chunkIndex: number,
    totalChunks: number,
  ): Promise<UploadTaskParams> => {
    if (!baseParams) throw new Error("Upload signature missing");
    const response = await api.getChunkUploadSignature({
      vaultId,
      publicId: baseParams.public_id,
      chunkIndex,
      totalChunks,
      fileSize: compressedFile.size,
      resourceType,
    });
    return toTaskParams(response);
  };

  return new Promise<UploadedMedia>((resolve, reject) => {
    enqueueUpload({
      file: compressedFile,
      vaultId,
      taskId,
      getParams,
      getChunkParams,
      onProgress: (stage, progress) => onProgress?.(fileIndex, stage, progress),
      onComplete: async (result) => {
        try {
          const duration = isVideo ? await getVideoDuration(compressedFile) : undefined;
          const media: UploadedMedia = {
            id: crypto.randomUUID(),
            type: isVideo ? "video" : "image",
            name: file.name,
            size: formatBytes(compressedFile.size),
            date: new Date().toISOString(),
            url: result.secure_url,
            public_id: result.public_id,
            duration,
            cloudinaryPublicId: result.cloudinaryPublicId,
          };
          await removeQueuedUpload(taskId);
          resolve(media);
        } catch (error) {
          reject(error instanceof Error ? error : new Error("Failed to finalize upload"));
        }
      },
      onError: async (error) => {
        await incrementQueuedUploadAttempts(taskId).catch(() => undefined);
        onProgress?.(fileIndex, "error", {
          loaded: 0,
          total: compressedFile.size,
          percentage: 0,
        });
        reject(error);
      },
      signal,
    });
  });
}

export async function uploadFilesToCloudinary(
  options: UploadBatchOptions,
): Promise<UploadBatchResult> {
  const { files, vaultId, onProgress, onFileComplete, signal } = options;
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) controller.abort();

  const media: UploadedMedia[] = [];
  const failed: UploadBatchResult["failed"] = [];

  await Promise.all(
    files.map(async (file, fileIndex) => {
      const taskId = crypto.randomUUID();
      try {
        const uploaded = await uploadOne(
          file,
          vaultId,
          fileIndex,
          taskId,
          onProgress,
          controller.signal,
        );
        media.push(uploaded);
        await onFileComplete?.(uploaded, fileIndex);
      } catch (error) {
        if (controller.signal.aborted) return;
        const normalized = error instanceof Error ? error : new Error("Upload failed");
        failed.push({ file, fileIndex, error: normalized });
      }
    }),
  );

  signal?.removeEventListener("abort", abort);
  return { media, failed, aborted: controller.signal.aborted };
}

export async function queueFilesForLaterUpload(
  vaultId: string,
  files: File[],
  onProgress?: UploadProgressCallback,
): Promise<string[]> {
  const ids: string[] = [];
  for (let index = 0; index < files.length; index++) {
    const file = files[index];
    const id = crypto.randomUUID();
    await persistQueuedUpload(file, vaultId, id);
    ids.push(id);
    onProgress?.(index, "queued", {
      loaded: 0,
      total: file.size,
      percentage: 0,
      speed: "Waiting for connection",
    });
  }
  return ids;
}

let resumeInProgress = false;

/**
 * Re-attempt uploads whose blobs survived in IndexedDB (offline queue or a
 * reload mid-upload). Safe to call on every online transition and app start.
 */
export async function resumePendingUploads(
  onMedia: (vaultId: string, media: UploadedMedia) => Promise<void> | void,
): Promise<number> {
  if (resumeInProgress || !navigator.onLine) return 0;

  resumeInProgress = true;
  let resumed = 0;

  try {
    const queued = await getQueuedUploads();
    for (const item of queued) {
      if (!navigator.onLine) break;
      try {
        const file = queuedUploadToFile(item);
        const media = await uploadOne(
          file,
          item.vaultId,
          resumed,
          item.id,
          undefined,
          new AbortController().signal,
        );
        await onMedia(item.vaultId, media);
        resumed++;
      } catch (error) {
        console.warn(`Failed to resume upload ${item.id}`, error);
      }
    }
  } finally {
    resumeInProgress = false;
  }

  return resumed;
}

export function getUploadQueueStats() {
  return getQueueStats();
}

export function clearUploadQueues() {
  clearQueues();
}

export { clearQueuedUploads };

function getVideoDuration(file: File): Promise<string | undefined> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.src = url;
    video.addEventListener("loadedmetadata", () => {
      URL.revokeObjectURL(url);
      const duration = video.duration;
      const minutes = Math.floor(duration / 60);
      const seconds = Math.floor(duration % 60);
      resolve(`${minutes}:${seconds.toString().padStart(2, "0")}`);
    });
    video.addEventListener("error", () => {
      URL.revokeObjectURL(url);
      resolve(undefined);
    });
  });
}
