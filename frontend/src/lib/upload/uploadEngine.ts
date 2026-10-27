import PQueue from "p-queue";
import pRetry from "p-retry";
import { apiUrl } from "../api";
import { authHeaders } from "../session";
import { getDeviceHeaders } from "../deviceInfo";

export interface UploadProgress {
  loaded: number;
  total: number;
  percentage: number;
  speed?: string;
  eta?: string;
}

export type UploadStage =
  | "queued"
  | "preparing"
  | "uploading"
  | "saving"
  | "saved"
  | "error";

export interface UploadTaskParams {
  signature: string;
  timestamp: number;
  api_key: string;
  cloud_name: string;
  folder: string;
  resource_type: string;
  public_id: string;
  chunked: boolean;
  chunk_size: number;
  total_chunks: number;
}

export interface UploadResult {
  secure_url: string;
  public_id: string;
  resource_type: string;
  cloudinaryPublicId: string;
  bytes?: number;
  format?: string;
}

export interface UploadTask {
  id: string;
  file: File;
  vaultId: string;
  getParams: () => Promise<UploadTaskParams>;
  getChunkParams?: (
    chunkIndex: number,
    totalChunks: number,
  ) => Promise<UploadTaskParams>;
  onProgress: (stage: UploadStage, progress: UploadProgress) => void;
  onComplete: (result: UploadResult) => void;
  onError: (error: Error) => void;
  onSettled?: () => void;
  signal: AbortSignal;
}

const CHUNK_SIZE = 6 * 1024 * 1024;
const SINGLE_UPLOAD_THRESHOLD = 20 * 1024 * 1024;
export const UPLOAD_QUEUE_LIMITS = { image: 3, video: 1 };

const imageQueue = new PQueue({ concurrency: UPLOAD_QUEUE_LIMITS.image });
const videoQueue = new PQueue({ concurrency: UPLOAD_QUEUE_LIMITS.video });

let onlineWaiters: Array<() => void> = [];

if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    const waiters = onlineWaiters;
    onlineWaiters = [];
    waiters.forEach((resolve) => resolve());
  });
}

function getQueue(file: File): PQueue {
  return file.type.startsWith("video/") ? videoQueue : imageQueue;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function formatSpeed(bytesPerSecond: number): string {
  return `${formatBytes(bytesPerSecond)}/s`;
}

export function formatETA(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "calculating…";
  if (seconds < 60) return `${Math.max(1, Math.ceil(seconds))}s`;
  if (seconds < 3600) return `${Math.ceil(seconds / 60)}m`;
  return `${Math.ceil(seconds / 3600)}h`;
}

function waitForOnline(signal: AbortSignal): Promise<void> {
  if (typeof navigator === "undefined" || navigator.onLine) return Promise.resolve();

  return new Promise((resolve, reject) => {
    const onAbort = () => {
      onlineWaiters = onlineWaiters.filter((fn) => fn !== onOnline);
      reject(new DOMException("Upload aborted", "AbortError"));
    };
    const onOnline = () => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    };

    onlineWaiters.push(onOnline);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function assertNotAborted(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException("Upload aborted", "AbortError");
}

function xhrUpload(
  url: string,
  formData: FormData,
  headers: Record<string, string>,
  onProgress: (loaded: number, total: number) => void,
  signal: AbortSignal,
): Promise<any> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();

    const abort = () => xhr.abort();
    signal.addEventListener("abort", abort, { once: true });

    const cleanup = () => signal.removeEventListener("abort", abort);

    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) onProgress(event.loaded, event.total);
    });

    xhr.addEventListener("load", () => {
      cleanup();
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch {
          reject(new Error("Cloudinary returned an unreadable response"));
        }
        return;
      }

      let message = `Upload failed (${xhr.status})`;
      try {
        const body = JSON.parse(xhr.responseText);
        message = body?.error?.message || body?.message || message;
      } catch {
        /* ignore */
      }
      const error = new Error(message) as Error & { status?: number };
      error.status = xhr.status;
      reject(error);
    });

    xhr.addEventListener("error", () => {
      cleanup();
      reject(new Error("Network error during upload"));
    });
    xhr.addEventListener("abort", () => {
      cleanup();
      reject(new DOMException("Upload aborted", "AbortError"));
    });

    xhr.open("POST", url);
    Object.entries(headers).forEach(([key, value]) => xhr.setRequestHeader(key, value));
    xhr.send(formData);
  });
}

function isRetryable(error: unknown): boolean {
  const status = (error as { status?: number })?.status;
  if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
    return false;
  }
  if (error instanceof DOMException && error.name === "AbortError") return false;
  return true;
}

async function uploadSingle(
  task: UploadTask,
  params: UploadTaskParams,
  signal: AbortSignal,
  report: (stage: UploadStage, loaded: number, total: number) => void,
): Promise<UploadResult> {
  const formData = new FormData();
  formData.append("file", task.file);
  formData.append("api_key", params.api_key);
  formData.append("timestamp", String(params.timestamp));
  formData.append("signature", params.signature);
  formData.append("folder", params.folder);
  formData.append("public_id", params.public_id);

  const url = `https://api.cloudinary.com/v1_1/${params.cloud_name}/${params.resource_type}/upload`;

  const data = await pRetry(
    () =>
      xhrUpload(
        url,
        formData,
        {},
        (loaded, total) => report("uploading", Math.min(loaded, task.file.size), total || task.file.size),
        signal,
      ),
    {
      retries: 3,
      factor: 2,
      minTimeout: 1000,
      maxTimeout: 10000,
      onFailedAttempt: (error) => {
        if (signal.aborted || !isRetryable(error)) throw error;
      },
    },
  );

  return {
    secure_url: data.secure_url,
    public_id: data.public_id,
    resource_type: data.resource_type,
    cloudinaryPublicId: data.public_id,
    bytes: data.bytes,
    format: data.format,
  };
}

function createChunks(file: File): Array<{ index: number; start: number; end: number; blob: Blob }> {
  const total = Math.max(1, Math.ceil(file.size / CHUNK_SIZE));
  return Array.from({ length: total }, (_, index) => {
    const start = index * CHUNK_SIZE;
    const end = Math.min(start + CHUNK_SIZE, file.size);
    return { index, start, end, blob: file.slice(start, end) };
  });
}

async function uploadChunked(
  task: UploadTask,
  baseParams: UploadTaskParams,
  signal: AbortSignal,
  report: (stage: UploadStage, loaded: number, total: number) => void,
): Promise<UploadResult> {
  const chunks = createChunks(task.file);
  const total = chunks.length;
  let lastResponse: any = null;

  for (const chunk of chunks) {
    assertNotAborted(signal);

    const params = task.getChunkParams
      ? await task.getChunkParams(chunk.index, total)
      : baseParams;

    const formData = new FormData();
    formData.append("file", chunk.blob, task.file.name);
    formData.append("api_key", params.api_key);
    formData.append("timestamp", String(params.timestamp));
    formData.append("signature", params.signature);
    formData.append("folder", params.folder);
    formData.append("public_id", params.public_id);

    const url = `https://api.cloudinary.com/v1_1/${params.cloud_name}/${params.resource_type}/upload`;
    const headers = {
      "X-Unique-Upload-Id": params.public_id,
      "Content-Range": `bytes ${chunk.start}-${chunk.end - 1}/${task.file.size}`,
    };

    lastResponse = await pRetry(
      () =>
        xhrUpload(
          url,
          formData,
          headers,
          (loaded) => report("uploading", chunk.start + Math.min(loaded, chunk.blob.size), task.file.size),
          signal,
        ),
      {
        retries: 3,
        factor: 2,
        minTimeout: 1000,
        maxTimeout: 10000,
        onFailedAttempt: (error) => {
          if (signal.aborted || !isRetryable(error)) throw error;
        },
      },
    );

    report("uploading", chunk.end, task.file.size);
  }

  // The final chunk response already describes the finished asset. The explicit
  // completion call confirms processing and is used as the source of truth.
  try {
    const response = await fetch(apiUrl("/api/uploads/complete-chunked"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...authHeaders(task.vaultId),
        ...getDeviceHeaders(),
      },
      body: JSON.stringify({
        vaultId: task.vaultId,
        publicId: baseParams.public_id,
        resourceType: baseParams.resource_type,
      }),
      signal,
    });

    if (response.ok) {
      const data = await response.json();
      return {
        secure_url: data.result.secure_url,
        public_id: data.result.public_id,
        resource_type: data.result.resource_type,
        cloudinaryPublicId: data.result.public_id,
        bytes: data.result.bytes,
        format: data.result.format,
      };
    }
  } catch (error) {
    if (signal.aborted) throw error;
  }

  if (!lastResponse?.secure_url) {
    throw new Error("Upload finished but Cloudinary did not return an asset URL");
  }

  return {
    secure_url: lastResponse.secure_url,
    public_id: lastResponse.public_id,
    resource_type: lastResponse.resource_type,
    cloudinaryPublicId: lastResponse.public_id,
    bytes: lastResponse.bytes,
    format: lastResponse.format,
  };
}

async function processUploadTask(task: UploadTask): Promise<void> {
  const { file, onProgress, onComplete, onError, signal } = task;
  const startedAt = Date.now();
  let lastLoaded = 0;
  let lastPercentage = 0;

  const report = (stage: UploadStage, loaded: number, total: number) => {
    // Progress must never move backwards, even after a retry.
    const safeLoaded = Math.min(Math.max(loaded, lastLoaded), total || file.size);
    lastLoaded = safeLoaded;

    const percentage = total > 0 ? Math.min(100, Math.round((safeLoaded / total) * 100)) : 0;
    lastPercentage = Math.max(lastPercentage, percentage);

    const elapsed = Math.max((Date.now() - startedAt) / 1000, 0.001);
    const speed = safeLoaded > 0 ? safeLoaded / elapsed : 0;
    const remaining = Math.max((total || file.size) - safeLoaded, 0);

    onProgress(stage, {
      loaded: safeLoaded,
      total: total || file.size,
      percentage: lastPercentage,
      speed: stage === "uploading" ? formatSpeed(speed) : undefined,
      eta: stage === "uploading" && speed > 0 ? formatETA(remaining / speed) : undefined,
    });
  };

  try {
    report("queued", 0, file.size);

    if (!navigator.onLine) {
      onProgress("queued", {
        loaded: 0,
        total: file.size,
        percentage: 0,
        speed: "Waiting for connection",
      });
      await waitForOnline(signal);
    }

    report("preparing", 0, file.size);

    const params = await task.getParams();
    const willChunk =
      params.chunked &&
      (file.size > SINGLE_UPLOAD_THRESHOLD || params.total_chunks > 1);

    report("uploading", 0, file.size);

    const result = willChunk
      ? await uploadChunked(task, params, signal, report)
      : await uploadSingle(task, params, signal, report);

    assertNotAborted(signal);
    report("saving", file.size, file.size);
    onComplete(result);
    report("saved", file.size, file.size);
  } catch (error) {
    const normalized =
      error instanceof DOMException && error.name === "AbortError"
        ? new Error("Upload aborted")
        : error instanceof Error
          ? error
          : new Error("Upload failed");
    onError(normalized);
  } finally {
    task.onSettled?.();
  }
}

export interface EnqueueUploadOptions {
  file: File;
  vaultId: string;
  taskId?: string;
  getParams: () => Promise<UploadTaskParams>;
  getChunkParams?: (
    chunkIndex: number,
    totalChunks: number,
  ) => Promise<UploadTaskParams>;
  onProgress: (stage: UploadStage, progress: UploadProgress) => void;
  onComplete: (result: UploadResult) => void;
  onError: (error: Error) => void;
  onSettled?: () => void;
  signal: AbortSignal;
}

export function enqueueUpload(options: EnqueueUploadOptions): string {
  const taskId =
    options.taskId ||
    `${options.file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

  const task: UploadTask = { ...options, id: taskId };
  const queue = getQueue(options.file);

  options.onProgress("queued", {
    loaded: 0,
    total: options.file.size,
    percentage: 0,
  });

  queue
    .add(() => processUploadTask(task), { signal: options.signal })
    .catch((error) => {
      if (!options.signal.aborted) {
        options.onError(error instanceof Error ? error : new Error("Upload failed"));
      }
      options.onSettled?.();
    });

  return taskId;
}

export function getQueueStats() {
  return {
    image: { pending: imageQueue.pending, size: imageQueue.size },
    video: { pending: videoQueue.pending, size: videoQueue.size },
  };
}

export function clearQueues(): void {
  imageQueue.clear();
  videoQueue.clear();
}

export { imageQueue, videoQueue, CHUNK_SIZE, SINGLE_UPLOAD_THRESHOLD };
