import { api, type UploadSignatureResponse } from "./api";
import { compressImage } from "./upload/mediaProcessing";
import { getOriginalQualityPreference } from "./upload/uploadPreferences";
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

export { compressImage };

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
  folderId?: string | null;
}

export interface UploadProgressCallback {
  (fileIndex: number, stage: UploadStage, progress: UploadProgress): void;
}

export interface UploadBatchOptions {
  files: File[];
  vaultId: string;
  /** Upload the original bytes without compression or format conversion. */
  originalQuality?: boolean;
  folderId?: string | null;
  onProgress?: UploadProgressCallback;
  onFileComplete?: (media: UploadedMedia, fileIndex: number) => void | Promise<void>;
  signal?: AbortSignal;
}

export interface UploadBatchResult {
  media: UploadedMedia[];
  failed: Array<{ file: File; fileIndex: number; error: Error }>;
  aborted: boolean;
}

function toTaskParams(response: UploadSignatureResponse): UploadTaskParams {
  if (
    response.provider === "r2" ||
    !response.signature ||
    typeof response.timestamp !== "number" ||
    !response.api_key ||
    !response.cloud_name
  ) {
    throw new Error("Cloudinary upload signature is incomplete");
  }

  return {
    signature: response.signature,
    timestamp: response.timestamp,
    api_key: response.api_key,
    cloud_name: response.cloud_name,
    resource_type: response.resource_type,
    public_id: response.public_id,
    upload_id: response.upload_id || response.public_id,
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
  originalQuality = getOriginalQualityPreference(),
  folderId: string | null = null,
): Promise<UploadedMedia> {
  const isVideo = file.type.startsWith("video/");
  const resourceType = isVideo ? "video" : "image";

  onProgress?.(fileIndex, "preparing", {
    loaded: 0,
    total: file.size,
    percentage: 0,
  });

  const preparedFile = await compressImage(file, { preserveOriginal: originalQuality });

  await persistQueuedUpload(preparedFile, vaultId, taskId, folderId);

  let baseParams: UploadTaskParams | null = null;

  const getParams = async (): Promise<UploadTaskParams> => {
    const response = await api.getUploadSignature({
      vaultId,
      fileName: preparedFile.name,
      fileSize: preparedFile.size,
      resourceType,
      folderId,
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
      fileSize: preparedFile.size,
      resourceType,
    });
    return toTaskParams(response);
  };

  return new Promise<UploadedMedia>((resolve, reject) => {
    enqueueUpload({
      file: preparedFile,
      vaultId,
      taskId,
      getParams,
      getChunkParams,
      onProgress: (stage, progress) => onProgress?.(fileIndex, stage, progress),
      onComplete: async (result) => {
        try {
          const duration = isVideo ? await getVideoDuration(preparedFile) : undefined;
          const media: UploadedMedia = {
            id: crypto.randomUUID(),
            type: isVideo ? "video" : "image",
            name: file.name,
            size: formatBytes(preparedFile.size),
            date: new Date().toISOString(),
            url: result.secure_url,
            public_id: result.public_id,
            duration,
            cloudinaryPublicId: result.cloudinaryPublicId,
            folderId,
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
          total: preparedFile.size,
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
  const {
    files,
    vaultId,
    originalQuality,
    folderId = null,
    onProgress,
    onFileComplete,
    signal,
  } = options;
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
          originalQuality,
          folderId,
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
  folderId: string | null = null,
): Promise<string[]> {
  const ids: string[] = [];
  for (let index = 0; index < files.length; index++) {
    const file = files[index];
    const id = crypto.randomUUID();
    await persistQueuedUpload(file, vaultId, id, folderId);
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
          undefined,
          item.folderId ?? null,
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
