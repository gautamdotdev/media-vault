import { create } from "zustand";
import type { UploadJob } from "@/lib/api";
import type { UploadProgress } from "@/lib/upload/uploadEngine";
import { queueThumbnail } from "./thumbnailQueue";

export type UploadV2Status =
  | "idle"
  | "queued"
  | "preparing"
  | "uploading"
  | "saving"
  | "processing"
  | "done"
  | "error";

export interface UploadV2Item {
  clientId: string;
  name: string;
  size: number;
  mimeType: string;
  /** Only present while this tab still holds the file. Never persisted. */
  file: File | null;
  status: UploadV2Status;
  progress: UploadProgress;
  error?: string | null;
  jobId?: string | null;
  thumbnailUrl?: string | null;
  serverJob?: boolean;
}

interface UploadV2State {
  vaultId: string | null;
  batchId: string | null;
  active: boolean;
  items: UploadV2Item[];

  addFiles: (vaultId: string, files: File[]) => string[];
  addServerJobs: (vaultId: string, jobs: UploadJob[]) => void;
  replaceFile: (clientId: string, file: File) => void;
  updateItem: (clientId: string, patch: Partial<UploadV2Item>) => void;
  removeItem: (clientId: string) => void;
  setActive: (active: boolean) => void;
  setBatchId: (batchId: string | null) => void;
  clear: () => void;
}

function newClientId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `upload-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function emptyProgress(size = 0): UploadProgress {
  return { loaded: 0, total: size, percentage: 0 };
}

/**
 * Thumbnails arrive one by one. Updating the Zustand store per thumbnail
 * re-rendered the whole upload list once per file, so 80 photos meant 80
 * full-list renders while the user was still picking files. Coalesce them into
 * one render per frame instead.
 */
const pendingThumbnails = new Map<string, string>();
let thumbnailFrame: number | null = null;

function scheduleIdle(callback: () => void): void {
  if (typeof requestIdleCallback === "function") {
    requestIdleCallback(callback, { timeout: 1500 });
  } else {
    window.setTimeout(callback, 32);
  }
}

function statusFromJob(job: UploadJob): UploadV2Status {
  switch (job.status) {
    case "completed":
      return "done";
    case "failed":
    case "cancelled":
    case "expired":
      return "error";
    case "uploaded":
    case "finalizing":
    case "stalled":
      return "processing";
    case "uploading":
    case "retrying":
      return "uploading";
    default:
      return "queued";
  }
}

export const useUploadV2Store = create<UploadV2State>()((set, get) => {
  /** Coalesce thumbnail updates so a multi-file pick renders once per frame. */
  const enqueueThumbnail = (clientId: string, file: File) => {
    scheduleIdle(() => {
      void queueThumbnail(file).then((thumbnailUrl) => {
        if (!thumbnailUrl) return;
        pendingThumbnails.set(clientId, thumbnailUrl);
        if (thumbnailFrame !== null) return;
        thumbnailFrame = requestAnimationFrame(() => {
          thumbnailFrame = null;
          const batch = new Map(pendingThumbnails);
          pendingThumbnails.clear();
          if (batch.size === 0) return;
          set((current) => ({
            items: current.items.map((existing) => {
              const thumbnail = batch.get(existing.clientId);
              return thumbnail ? { ...existing, thumbnailUrl: thumbnail } : existing;
            }),
          }));
        });
      });
    });
  };

  return {
    vaultId: null,
    batchId: null,
    active: false,
    items: [],

    addFiles: (vaultId, files) => {
      const state = get();
      if (state.vaultId !== vaultId) {
        set({ vaultId, batchId: null, active: false, items: [] });
      }

      const ids: string[] = [];
      const additions: UploadV2Item[] = files.map((file) => {
        const clientId = newClientId();
        ids.push(clientId);
        return {
          clientId,
          name: file.name,
          size: file.size,
          mimeType: file.type,
          file,
          status: "idle",
          progress: emptyProgress(file.size),
          error: null,
          jobId: null,
          thumbnailUrl: null,
          serverJob: false,
        };
      });

      set((current) => ({ items: [...current.items, ...additions] }));

      // Queue thumbnails after the list has painted, so picking 100 files shows
      // the rows immediately instead of blocking on decodes.
      additions.forEach((item) => {
        if (item.file) enqueueThumbnail(item.clientId, item.file);
      });

      return ids;
    },

    addServerJobs: (vaultId, jobs) => {
      const state = get();
      if (state.vaultId !== vaultId) {
        set({ vaultId, batchId: null, active: false, items: [] });
      }

      set((current) => {
        const items = [...current.items];
        for (const job of jobs) {
          if (!["created", "uploading", "retrying", "stalled", "uploaded", "finalizing", "failed"].includes(job.status)) {
            continue;
          }
          const existingIndex = items.findIndex(
            (item) => item.jobId === job.jobId || item.clientId === job.clientId,
          );
          const progress: UploadProgress = {
            loaded: job.bytesUploaded || 0,
            total: job.fileSize || 0,
            percentage:
              job.fileSize > 0
                ? Math.min(100, Math.round(((job.bytesUploaded || 0) / job.fileSize) * 100))
                : 0,
          };
          if (existingIndex >= 0) {
            const existing = items[existingIndex];
            items[existingIndex] = {
              ...existing,
              jobId: job.jobId,
              serverJob: existing.file ? existing.serverJob : true,
              status: existing.status === "done" ? "done" : statusFromJob(job),
              progress: existing.status === "done" ? existing.progress : progress,
              error:
                job.status === "failed"
                  ? job.lastError?.message || "Upload failed"
                  : existing.error,
            };
            continue;
          }
          items.push({
            clientId: job.clientId,
            name: job.fileName,
            size: job.fileSize,
            mimeType: job.mimeType || "",
            file: null,
            status: statusFromJob(job),
            progress,
            error: job.status === "failed" ? job.lastError?.message || "Upload failed" : null,
            jobId: job.jobId,
            thumbnailUrl: null,
            serverJob: true,
          });
        }
        return { items };
      });
    },

    replaceFile: (clientId, file) => {
      set((current) => ({
        items: current.items.map((item) =>
          item.clientId === clientId
            ? {
                ...item,
                file,
                name: file.name,
                size: file.size,
                mimeType: file.type,
                status: "queued",
                error: null,
                progress: emptyProgress(file.size),
              }
            : item,
        ),
      }));
      enqueueThumbnail(clientId, file);
    },

    updateItem: (clientId, patch) => {
      set((current) => ({
        items: current.items.map((item) =>
          item.clientId === clientId ? { ...item, ...patch } : item,
        ),
      }));
    },

    removeItem: (clientId) => {
      set((current) => ({
        items: current.items.filter((item) => item.clientId !== clientId),
      }));
    },

    setActive: (active) => set({ active }),
    setBatchId: (batchId) => set({ batchId }),
    clear: () => {
      pendingThumbnails.clear();
      set({ vaultId: null, batchId: null, active: false, items: [] });
    },
  };
});
