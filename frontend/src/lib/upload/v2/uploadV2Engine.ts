import PQueue from "p-queue";
import pRetry from "p-retry";
import { api, type CompleteUploadJobResult, type UploadJob, type UploadJobCreateInput } from "@/lib/api";
import type { MediaItem } from "@/components/vault/types";
import {
  formatETA,
  formatSpeed,
  type UploadProgress,
  type UploadStage,
} from "../uploadEngine";
import { compressImage } from "../mediaProcessing";
import { getOriginalQualityPreference } from "../uploadPreferences";
import {
  persistQueuedUpload,
  requestPersistentStorage,
} from "../offlineUploadStore";
import { getDeviceHeaders, getDeviceId } from "../../deviceInfo";
import { deviceProfile } from "./deviceProfile";
import { useUploadV2Store } from "./uploadV2Store";

const CHUNK_SIZE = 6 * 1024 * 1024;
const SINGLE_UPLOAD_THRESHOLD = 20 * 1024 * 1024;
const SIGNATURE_REFRESH_AFTER_MS = 50 * 60 * 1000;

/** Network retries are intentionally generous: original-quality files are
 * large and a flaky mobile connection should not force a manual re-select. */
const NETWORK_RETRY = {
  retries: 4,
  factor: 2,
  minTimeout: 1200,
  maxTimeout: 20000,
  randomize: true,
} as const;

const imageQueue = new PQueue({ concurrency: deviceProfile.imageConcurrency });
const videoQueue = new PQueue({ concurrency: deviceProfile.videoConcurrency });
/** Image compression is CPU-bound, so it gets its own small queue. */
const prepareQueue = new PQueue({ concurrency: 2 });

export interface UploadV2Options {
  vaultId: string;
  files: File[];
  /**
   * Upload the untouched original bytes (full resolution, original format).
   * Defaults to the persisted upload preference.
   */
  originalQuality?: boolean;
  /** Retry an existing item instead of creating a new one. */
  retryClientId?: string;
  /** Place uploaded files in this folder (null/undefined = vault root). */
  folderId?: string | null;
  onProgress?: (fileIndex: number, stage: UploadStage, progress: UploadProgress) => void;
  onFileComplete?: (
    media: MediaItem,
    clientId: string,
    fileIndex: number,
  ) => void | Promise<void>;
  signal?: AbortSignal;
}

export interface UploadV2Failure {
  clientId: string;
  file: File;
  fileIndex: number;
  error: Error;
}

export interface UploadV2Result {
  media: MediaItem[];
  failed: UploadV2Failure[];
  pending: string[];
  aborted: boolean;
  queued?: boolean;
}

interface Entry {
  clientId: string;
  file: File;
  fileIndex: number;
  originalName: string;
}

function uuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `upload-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function assertNotAborted(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException("Upload aborted", "AbortError");
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException("Upload aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * While the device is offline, wait for the `online` event (bounded by
 * `timeoutMs`) instead of burning retries on requests that cannot succeed.
 */
function waitForOnline(signal: AbortSignal, timeoutMs = 15000): Promise<void> {
  if (typeof navigator === "undefined" || navigator.onLine) return Promise.resolve();

  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(finish, timeoutMs);

    function cleanup() {
      window.clearTimeout(timer);
      window.removeEventListener("online", finish);
      signal.removeEventListener("abort", onAbort);
    }
    function finish() {
      cleanup();
      resolve();
    }
    function onAbort() {
      cleanup();
      reject(new DOMException("Upload aborted", "AbortError"));
    }

    window.addEventListener("online", finish, { once: true });
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function normalizeError(error: unknown): Error {
  if (error instanceof Error) return error;
  return new Error(typeof error === "string" ? error : "Upload failed");
}

function isRetryable(error: unknown): boolean {
  const status = (error as { status?: number })?.status;
  if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
    return false;
  }
  if (error instanceof DOMException && error.name === "AbortError") return false;
  return true;
}

function errorCode(error: Error): string {
  const status = (error as { status?: number }).status;
  if (status === 413) return "FILE_TOO_LARGE";
  if (status === 401) return "SESSION_EXPIRED";
  if (status === 429) return "RATE_LIMITED";
  return "UPLOAD_FAILED";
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

function xhrPut(
  url: string,
  file: File,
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
        resolve({ uploaded: true });
        return;
      }
      let message = `Upload failed (${xhr.status})`;
      try {
        const body = JSON.parse(xhr.responseText);
        message = body?.error?.message || body?.message || message;
      } catch {
        const match = /<Message>([^<]+)<\/Message>/i.exec(xhr.responseText || "");
        if (match) message = match[1];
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

    xhr.open("PUT", url);
    Object.entries(headers).forEach(([key, value]) => xhr.setRequestHeader(key, value));
    xhr.send(file);
  });
}

function createChunks(file: File, chunkSize: number) {
  const size = chunkSize > 0 ? chunkSize : CHUNK_SIZE;
  const total = Math.max(1, Math.ceil(file.size / size));
  return Array.from({ length: total }, (_, index) => {
    const start = index * size;
    const end = Math.min(start + size, file.size);
    return { index, start, end, blob: file.slice(start, end) };
  });
}

function progressSnapshot(
  loaded: number,
  total: number,
  startedAt: number,
  stage: UploadStage,
): UploadProgress {
  const safeTotal = total || 1;
  const percentage = Math.min(100, Math.round((loaded / safeTotal) * 100));
  const elapsed = Math.max((Date.now() - startedAt) / 1000, 0.001);
  const speed = loaded > 0 ? loaded / elapsed : 0;
  const remaining = Math.max(safeTotal - loaded, 0);
  return {
    loaded,
    total: safeTotal,
    percentage,
    speed: stage === "uploading" ? formatSpeed(speed) : undefined,
    eta: stage === "uploading" && speed > 0 ? formatETA(remaining / speed) : undefined,
  };
}

interface PushAssetOptions {
  file: File;
  job: UploadJob;
  getSignature: () => Promise<UploadJob["signature"]>;
  signal: AbortSignal;
  onBytes: (bytes: number) => void;
}

function getCloudinarySignatureFields(
  signature: NonNullable<UploadJob["signature"]>,
): { apiKey: string; timestamp: number; signature: string; publicId: string; cloudName: string } {
  if (
    signature.provider === "r2" ||
    signature.upload_url ||
    !signature.api_key ||
    typeof signature.timestamp !== "number" ||
    !signature.signature ||
    !signature.public_id ||
    !signature.cloud_name
  ) {
    throw new Error("Cloudinary upload signature is incomplete");
  }

  return {
    apiKey: signature.api_key,
    timestamp: signature.timestamp,
    signature: signature.signature,
    publicId: signature.public_id,
    cloudName: signature.cloud_name,
  };
}

async function pushAsset({ file, job, getSignature, signal, onBytes }: PushAssetOptions): Promise<any> {
  let signature = job.signature;
  if (!signature) signature = await getSignature();
  if (!signature) throw new Error("Upload signature missing");

  const provider = signature.provider || "cloudinary";
  if (provider === "r2" || signature.upload_url) {
    if (!signature.upload_url) throw new Error("R2 upload URL missing from signature");
    return pRetry(
      () =>
        xhrPut(
          signature!.upload_url as string,
          file,
          signature!.headers || {},
          (loaded, total) => onBytes(Math.min(loaded, file.size, total || file.size)),
          signal,
        ),
      {
        ...NETWORK_RETRY,
        onFailedAttempt: (error) => {
          if (signal.aborted || !isRetryable(error)) throw error;
        },
      },
    );
  }

  const resourceType =
    job.resourceType === "video" || (job.resourceType === "auto" && file.type.startsWith("video/"))
      ? "video"
      : "image";
  let cloudinaryFields = getCloudinarySignatureFields(signature);
  const baseUrl = `https://api.cloudinary.com/v1_1/${cloudinaryFields.cloudName}/${resourceType}/upload`;

  const refreshIfStale = async () => {
    const timestampMs = cloudinaryFields.timestamp * 1000;
    if (Date.now() - timestampMs > SIGNATURE_REFRESH_AFTER_MS) {
      const refreshed = await getSignature();
      if (!refreshed) throw new Error("Upload signature refresh failed");
      signature = refreshed;
      cloudinaryFields = getCloudinarySignatureFields(refreshed);
    }
  };

  // Decide from the bytes actually being uploaded: a retry may switch from an
  // optimized file to the (larger) original in "Original quality" mode while
  // reusing the same server job.
  const chunked = file.size > SINGLE_UPLOAD_THRESHOLD;

  if (!chunked) {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("api_key", cloudinaryFields.apiKey);
    formData.append("timestamp", String(cloudinaryFields.timestamp));
    formData.append("signature", cloudinaryFields.signature);
    formData.append("public_id", cloudinaryFields.publicId);

    return pRetry(
      () =>
        xhrUpload(
          baseUrl,
          formData,
          {},
          (loaded, total) => onBytes(Math.min(loaded, file.size, total || file.size)),
          signal,
        ),
      {
        ...NETWORK_RETRY,
        onFailedAttempt: (error) => {
          if (signal.aborted || !isRetryable(error)) throw error;
        },
      },
    );
  }

  const chunks = createChunks(file, job.chunkSize || CHUNK_SIZE);
  let lastResponse: any = null;

  for (const chunk of chunks) {
    assertNotAborted(signal);
    await refreshIfStale();

    const formData = new FormData();
    formData.append("file", chunk.blob, file.name);
    formData.append("api_key", cloudinaryFields.apiKey);
    formData.append("timestamp", String(cloudinaryFields.timestamp));
    formData.append("signature", cloudinaryFields.signature);
    formData.append("public_id", cloudinaryFields.publicId);

    lastResponse = await pRetry(
      () =>
        xhrUpload(
          baseUrl,
          formData,
          {
            "X-Unique-Upload-Id": signature!.public_id,
            "Content-Range": `bytes ${chunk.start}-${chunk.end - 1}/${file.size}`,
          },
          (loaded) => onBytes(chunk.start + Math.min(loaded, chunk.blob.size)),
          signal,
        ),
      {
        ...NETWORK_RETRY,
        onFailedAttempt: (error) => {
          if (signal.aborted || !isRetryable(error)) throw error;
        },
      },
    );

    onBytes(chunk.end);
  }

  return lastResponse;
}

type FinalizeResult =
  | { pending: true }
  | { pending: false; result: CompleteUploadJobResult };

async function finalizeJob(
  vaultId: string,
  jobId: string,
  signal: AbortSignal,
): Promise<FinalizeResult> {
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 6; attempt += 1) {
    assertNotAborted(signal);
    try {
      const result = await api.completeUploadJob(vaultId, jobId);
      return { pending: false, result };
    } catch (error) {
      lastError = error;
      const status = (error as { status?: number }).status;
      if (status && status >= 400 && status < 500 && status !== 409) throw error;
      if (status === 409) {
        // Cloudinary may still be processing. Wait, then ask the server again.
        await sleep(900 * (attempt + 1), signal);
        continue;
      }
      await sleep(700 * (attempt + 1), signal);
    }
  }

  try {
    const job = await api.getUploadJob(vaultId, jobId);
    if (job.status === "completed") {
      return {
        pending: false,
        result: {
          media: null,
          mediaCount: 0,
          job,
          alreadyCompleted: true,
        },
      };
    }
    if (job.status === "uploaded" || job.status === "finalizing" || job.status === "stalled") {
      return { pending: true };
    }
  } catch {
    /* fall through to the original error */
  }

  throw normalizeError(lastError);
}

interface ProcessJobOptions {
  vaultId: string;
  job: UploadJob;
  entry: Entry;
  signal: AbortSignal;
  onProgress?: UploadV2Options["onProgress"];
  onFileComplete?: UploadV2Options["onFileComplete"];
}

type ProcessResult =
  | { status: "done"; media: MediaItem | null }
  | { status: "pending" }
  | { status: "failed"; error: Error };

async function processJob({
  vaultId,
  job,
  entry,
  signal,
  onProgress,
  onFileComplete,
}: ProcessJobOptions): Promise<ProcessResult> {
  const store = useUploadV2Store.getState();
  const { file, clientId, fileIndex } = entry;
  const startedAt = Date.now();
  let lastLoaded = 0;
  let lastReportAt = 0;

  const report = (stage: UploadStage, loaded: number) => {
    const safeLoaded = Math.min(Math.max(loaded, lastLoaded), file.size);
    lastLoaded = safeLoaded;
    const progress = progressSnapshot(safeLoaded, file.size, startedAt, stage);
    store.updateItem(clientId, {
      status: stage === "saving" ? "saving" : stage === "saved" ? "done" : "uploading",
      progress,
    });
    onProgress?.(fileIndex, stage, progress);
  };

  let currentJob = job;
  let lastError: Error | null = null;

  for (let round = 0; round < 3; round += 1) {
    assertNotAborted(signal);
    store.updateItem(clientId, {
      status: "preparing",
      jobId: currentJob.jobId,
      error: null,
    });

    try {
      const signature = currentJob.signature || (await api.signUploadJob(vaultId, currentJob.jobId));
      currentJob = { ...currentJob, signature };

      store.updateItem(clientId, { status: "uploading" });
      report("uploading", 0);

      const response = await pushAsset({
        file,
        job: currentJob,
        getSignature: () => api.signUploadJob(vaultId, currentJob.jobId),
        signal,
        onBytes: (bytes) => {
          report("uploading", bytes);
          const now = Date.now();
          if (now - lastReportAt > 2500 || bytes >= file.size) {
            lastReportAt = now;
            void api
              .reportUploadJobProgress(vaultId, currentJob.jobId, { bytesUploaded: bytes })
              .catch(() => undefined);
          }
        },
      });

      const provider = currentJob.signature?.provider || "cloudinary";
      if (provider === "r2") {
        if (!response?.uploaded) throw new Error("Storage did not confirm the upload");
      } else if (!response?.public_id && !response?.secure_url) {
        throw new Error("Cloudinary did not confirm the upload");
      }

      assertNotAborted(signal);
      store.updateItem(clientId, { status: "saving" });
      report("saving", file.size);

      const finalized = await finalizeJob(vaultId, currentJob.jobId, signal);
      if (finalized.pending) {
        store.updateItem(clientId, {
          status: "processing",
          progress: progressSnapshot(file.size, file.size, startedAt, "saving"),
          error: "Cloudinary is still processing this file. It will appear automatically.",
        });
        onProgress?.(fileIndex, "saving", progressSnapshot(file.size, file.size, startedAt, "saving"));
        return { status: "pending" };
      }

      const media = finalized.result.media;
      store.updateItem(clientId, {
        status: "done",
        progress: { loaded: file.size, total: file.size, percentage: 100 },
        error: null,
      });
      onProgress?.(fileIndex, "saved", {
        loaded: file.size,
        total: file.size,
        percentage: 100,
      });

      if (media) await onFileComplete?.(media, clientId, fileIndex);
      return { status: "done", media };
    } catch (error) {
      if (signal.aborted) throw new DOMException("Upload aborted", "AbortError");
      lastError = normalizeError(error);

      let failedJob: UploadJob | null = null;
      try {
        failedJob = await api.failUploadJob(vaultId, currentJob.jobId, {
          code: errorCode(lastError),
          message: lastError.message,
          retryable: isRetryable(lastError),
        });
      } catch {
        /* the server may be unreachable; keep the original error */
      }

      // A quota failure can make the server re-route the job to another
      // storage account. Continue with the new signature/public id.
      if (failedJob?.status === "retrying" && failedJob.signature && round < 2) {
        currentJob = failedJob;
        store.updateItem(clientId, { jobId: failedJob.jobId });
        continue;
      }

      if (isRetryable(lastError) && round < 2) {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          await waitForOnline(signal);
        } else {
          await sleep(1200 * (round + 1), signal);
        }
        continue;
      }

      break;
    }
  }

  const error = lastError || new Error("Upload failed");
  store.updateItem(clientId, { status: "error", error: error.message });
  onProgress?.(fileIndex, "error", {
    loaded: lastLoaded,
    total: file.size,
    percentage: file.size > 0 ? Math.round((lastLoaded / file.size) * 100) : 0,
  });
  return { status: "failed", error };
}

async function canPersistFallback(files: File[]): Promise<boolean> {
  try {
    await requestPersistentStorage();
    const estimate = await navigator.storage?.estimate?.();
    if (!estimate?.quota) return true;
    const needed = files.reduce((total, file) => total + file.size, 0) * 1.2;
    return estimate.quota - (estimate.usage || 0) > needed;
  } catch {
    return true;
  }
}

async function queueForLater(vaultId: string, entries: Entry[]): Promise<void> {
  const store = useUploadV2Store.getState();
  for (const entry of entries) {
    await persistQueuedUpload(entry.file, vaultId, entry.clientId);
    store.updateItem(entry.clientId, {
      status: "queued",
      error: "Saved on this device — it will upload when you are back online.",
    });
  }
}

function entriesForFiles(vaultId: string, files: File[], retryClientId?: string): Entry[] {
  const store = useUploadV2Store.getState();
  if (retryClientId) {
    const item = store.items.find((candidate) => candidate.clientId === retryClientId);
    const file = item?.file || files[0];
    if (!item || !file) return [];
    return [
      {
        clientId: item.clientId,
        file,
        fileIndex: store.items.indexOf(item),
        originalName: item.name,
      },
    ];
  }

  const missing: File[] = [];
  const entries = files.map((file, fileIndex) => {
    const item = store.items.find(
      (candidate) =>
        candidate.file === file ||
        (candidate.name === file.name && candidate.size === file.size && candidate.file === null),
    );
    if (!item) {
      missing.push(file);
      return null;
    }
    if (item.file !== file) store.updateItem(item.clientId, { file });
    return {
      clientId: item.clientId,
      file,
      fileIndex,
      originalName: item.name,
    };
  });

  if (missing.length) {
    const ids = store.addFiles(vaultId, missing);
    let offset = 0;
    for (let index = 0; index < entries.length; index += 1) {
      if (entries[index]) continue;
      const clientId = ids[offset];
      offset += 1;
      const file = files[index];
      entries[index] = {
        clientId,
        file,
        fileIndex: index,
        originalName: file.name,
      };
    }
  }

  return entries.filter((entry): entry is Entry => Boolean(entry));
}

async function prepareFile(file: File, originalQuality: boolean): Promise<File> {
  if (originalQuality) return file;
  if (!deviceProfile.compressImages) return file;
  return compressImage(file);
}

/**
 * Upload System v2 entry point.
 *
 * The server owns the durable job state; this tab only holds the File objects.
 * If the tab is closed the user re-selects the file (or the server sweeper
 * finalizes an upload that already reached Cloudinary). Offline blobs are
 * persisted in Dexie only when the browser has enough quota.
 */
export async function uploadV2Files(options: UploadV2Options): Promise<UploadV2Result> {
  const { vaultId, files, retryClientId, folderId = null, onProgress, onFileComplete } = options;
  const originalQuality = options.originalQuality ?? getOriginalQualityPreference();
  const controller = new AbortController();
  const abort = () => controller.abort();
  options.signal?.addEventListener("abort", abort, { once: true });
  if (options.signal?.aborted) controller.abort();
  const signal = controller.signal;

  const store = useUploadV2Store.getState();
  const entries = entriesForFiles(vaultId, files, retryClientId);

  if (!entries.length) {
    return { media: [], failed: [], pending: [], aborted: false };
  }

  store.setActive(true);

  const media: MediaItem[] = [];
  const failed: UploadV2Failure[] = [];
  const pending: string[] = [];

  try {
    if (!navigator.onLine) {
      if (!(await canPersistFallback(entries.map((entry) => entry.file)))) {
        throw new Error(
          "You are offline and this device does not have enough free storage to queue the files. Reconnect and try again.",
        );
      }
      await queueForLater(vaultId, entries);
      return { media, failed, pending, aborted: false, queued: true };
    }

    // Compress images before asking the server for a job, so the job records
    // the size that will actually be uploaded. In original-quality mode the
    // files bypass this queue entirely and are uploaded byte-for-byte. Two at
    // a time keeps the CPU busy without freezing the tab, and results are
    // written by index so the server still receives the files in the order the
    // user picked them.
    let prepared: Entry[];
    if (originalQuality) {
      prepared = entries;
    } else {
      const preparedByIndex = new Array<Entry>(entries.length);
      try {
        await Promise.all(
          entries.map((entry, index) =>
            prepareQueue.add(async () => {
              assertNotAborted(signal);
              const file = await prepareFile(entry.file, originalQuality);
              assertNotAborted(signal);
              preparedByIndex[index] = { ...entry, file };
            }),
          ),
        );
      } catch (error) {
        prepareQueue.clear();
        throw error;
      }
      prepared = preparedByIndex;
    }

    const batchId = uuid();
    store.setBatchId(batchId);

    const inputs: UploadJobCreateInput[] = prepared.map((entry) => ({
      clientId: entry.clientId,
      fileName: entry.originalName,
      fileSize: entry.file.size,
      mimeType: entry.file.type || undefined,
      resourceType: entry.file.type.startsWith("video/") ? "video" : "image",
      lastModified: entry.file.lastModified,
      fingerprint: `${entry.originalName}|${entry.file.size}|${entry.file.lastModified}`,
      folderId: folderId || null,
    }));

    const deviceHeaders = getDeviceHeaders();
    const jobs: UploadJob[] = [];
    for (let index = 0; index < inputs.length; index += 50) {
      const slice = inputs.slice(index, index + 50);
      const created = await pRetry(
        () =>
          api.createUploadJobs({
            vaultId,
            batchId,
            deviceId: getDeviceId(),
            deviceName: deviceHeaders["X-Client-Device-Name"] || null,
            folderId: folderId || null,
            files: slice,
          }),
        {
          ...NETWORK_RETRY,
          retries: 2,
          onFailedAttempt: (error) => {
            if (signal.aborted || !isRetryable(error)) throw error;
          },
        },
      );
      jobs.push(...created);
    }

    const preparedByClient = new Map(prepared.map((entry) => [entry.clientId, entry]));

    jobs.forEach((job) => {
      store.updateItem(job.clientId, { jobId: job.jobId, status: "queued", error: null });
    });

    const tasks = jobs.map(async (job) => {
      const entry = preparedByClient.get(job.clientId);
      if (!entry) {
        return;
      }
      const queue = entry.file.type.startsWith("video/") ? videoQueue : imageQueue;
      try {
        const result = await queue.add(() =>
          processJob({
            vaultId,
            job,
            entry,
            signal,
            onProgress,
            onFileComplete,
          }),
        );
        if (!result) return;
        if (result.status === "done" && result.media) media.push(result.media);
        if (result.status === "pending") pending.push(entry.clientId);
        if (result.status === "failed") {
          failed.push({
            clientId: entry.clientId,
            file: entry.file,
            fileIndex: entry.fileIndex,
            error: result.error,
          });
        }
      } catch (error) {
        const normalized = normalizeError(error);
        if (signal.aborted) return;
        failed.push({
          clientId: entry.clientId,
          file: entry.file,
          fileIndex: entry.fileIndex,
          error: normalized,
        });
        store.updateItem(entry.clientId, { status: "error", error: normalized.message });
        void api
          .failUploadJob(vaultId, job.jobId, {
            code: errorCode(normalized),
            message: normalized.message,
            retryable: isRetryable(normalized),
          })
          .catch(() => undefined);
      }
    });

    await Promise.all(tasks);

    if (controller.signal.aborted) {
      await Promise.all(
        jobs.map((job) =>
          api.cancelUploadJob(vaultId, job.jobId).catch(() => undefined),
        ),
      );
    }

    return {
      media,
      failed,
      pending,
      aborted: controller.signal.aborted,
    };
  } catch (error) {
    if (controller.signal.aborted) {
      return { media, failed, pending, aborted: true };
    }

    const normalized = normalizeError(error);
    // Job creation itself failed (offline after the online check, server
    // unreachable, etc.). Fall back to the quota-gated device queue.
    if (isRetryable(normalized) && (await canPersistFallback(entries.map((entry) => entry.file)))) {
      await queueForLater(vaultId, entries);
      return { media, failed, pending, aborted: false, queued: true };
    }

    entries.forEach((entry) => {
      store.updateItem(entry.clientId, { status: "error", error: normalized.message });
    });
    throw normalized;
  } finally {
    options.signal?.removeEventListener("abort", abort);
    store.setActive(false);
  }
}

export function uploadV2QueueStats() {
  return {
    image: { pending: imageQueue.pending, size: imageQueue.size },
    video: { pending: videoQueue.pending, size: videoQueue.size },
  };
}

export async function cancelUploadV2Job(vaultId: string, jobId: string): Promise<void> {
  await api.cancelUploadJob(vaultId, jobId);
  const item = useUploadV2Store.getState().items.find((candidate) => candidate.jobId === jobId);
  if (item) {
    useUploadV2Store.getState().updateItem(item.clientId, {
      status: "error",
      error: "Upload cancelled.",
    });
  }
}
