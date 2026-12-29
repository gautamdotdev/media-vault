import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CloudOff,
  FileImage,
  FileVideo,
  Loader2,
  RefreshCw,
  Upload,
  X,
} from "lucide-react";
import { api, getMaxUploadFileBytes, type UploadJob } from "@/lib/api";
import { formatBytes, type UploadProgress, type UploadStage } from "@/lib/upload/uploadEngine";
import { useOriginalQualityPreference } from "@/lib/upload/uploadPreferences";
import { useUploadV2Store, type UploadV2Item } from "@/lib/upload/v2/uploadV2Store";
import { cancelUploadV2Job } from "@/lib/upload/v2/uploadV2Engine";
import { UploadQualityToggle } from "./UploadQualityToggle";
import { getFolderPath, type VaultFolder } from "./types";

export type UploadV2ResultSummary = {
  failed: number;
  queued?: boolean;
  pending?: number;
};

interface UploadViewV2Props {
  vaultId: string;
  onClose: () => void;
  onUpload: (
    files: File[],
    onProgress?: (fileIndex: number, stage: UploadStage, progress: UploadProgress) => void,
    options?: { retryClientId?: string; originalQuality?: boolean; folderId?: string | null },
  ) => Promise<UploadV2ResultSummary | void> | UploadV2ResultSummary | void;
  initialFiles?: File[];
  folders?: VaultFolder[];
  initialFolderId?: string | null;
}

function isBusyStatus(status: UploadV2Item["status"]) {
  return status === "preparing" || status === "uploading" || status === "saving";
}

function statusText(item: UploadV2Item): string {
  switch (item.status) {
    case "idle":
      return `${formatBytes(item.size)} · ready`;
    case "queued":
      return item.error || "Queued";
    case "preparing":
      return "Preparing…";
    case "uploading":
      return `${formatBytes(item.progress.loaded)} / ${formatBytes(item.progress.total || item.size)}${
        item.progress.speed ? ` · ${item.progress.speed}` : ""
      }${item.progress.eta ? ` · ${item.progress.eta} left` : ""}`;
    case "saving":
      return "Saving on the server…";
    case "processing":
      return item.error || "Cloudinary is still processing…";
    case "done":
      return `${formatBytes(item.size)} · saved`;
    case "error":
      return item.error || "Failed";
  }
}

export function UploadViewV2({
  vaultId,
  onClose,
  onUpload,
  initialFiles = [],
  folders = [],
  initialFolderId = null,
}: UploadViewV2Props) {
  const items = useUploadV2Store((state) => state.items);
  const active = useUploadV2Store((state) => state.active);
  const addFiles = useUploadV2Store((state) => state.addFiles);
  const removeItem = useUploadV2Store((state) => state.removeItem);
  const replaceFile = useUploadV2Store((state) => state.replaceFile);
  const clear = useUploadV2Store((state) => state.clear);

  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingJobs, setPendingJobs] = useState<UploadJob[]>([]);
  const [retryTarget, setRetryTarget] = useState<string | null>(null);
  const [originalQuality, setOriginalQuality] = useOriginalQualityPreference();
  const [folderId, setFolderId] = useState(initialFolderId ?? "");

  const inputRef = useRef<HTMLInputElement>(null);
  const retryInputRef = useRef<HTMLInputElement>(null);

  const busy = uploading || active;

  const refreshServerJobs = useCallback(async () => {
    try {
      await api.reconcileUploadJobs(vaultId).catch(() => undefined);
      const { jobs } = await api.listUploadJobs(vaultId, {
        status: "created,uploading,retrying,stalled,uploaded,finalizing",
        limit: 50,
      });
      setPendingJobs(jobs);
      useUploadV2Store.getState().addServerJobs(vaultId, jobs);
    } catch {
      /* offline or session expired — the local list still works */
    }
  }, [vaultId]);

  const prepareFiles = useCallback((incoming: FileList | File[] | null) => {
    if (!incoming) return [];
    // HEIC conversion and image optimization now happen at upload time
    // (`prepareFile`), so toggling "Original quality" applies to files that are
    // already in the list. When original quality is on, files are untouched.
    return Array.isArray(incoming) ? incoming : Array.from(incoming);
  }, []);

  const handleFiles = useCallback(
    (incoming: FileList | File[] | null) => {
      const prepared = prepareFiles(incoming);
      const maxFileSize = getMaxUploadFileBytes();
      const oversizedFiles = prepared.filter((file) => file.size > maxFileSize);
      const acceptableFiles = prepared.filter((file) => file.size <= maxFileSize);
      if (oversizedFiles.length) {
        setUploadError(
          `${oversizedFiles.length} file${oversizedFiles.length === 1 ? "" : "s"} exceed the ${formatBytes(maxFileSize)} per-file limit.`,
        );
      }
      if (acceptableFiles.length) {
        addFiles(vaultId, acceptableFiles);
        if (!oversizedFiles.length) setUploadError(null);
        setNotice(null);
      }
    },
    [addFiles, prepareFiles, vaultId],
  );

  useEffect(() => {
    const store = useUploadV2Store.getState();
    if (!store.active) store.clear();
    if (initialFiles.length) void handleFiles(initialFiles);
    void refreshServerJobs();
    // Initial mount only; the upload view is a single batch surface.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const uploadable = items.filter(
    (item) => item.file && (item.status === "idle" || item.status === "queued" || item.status === "error"),
  );

  const globalPercent =
    items.length > 0
      ? Math.round(
          items.reduce((sum, item) => sum + (item.status === "done" ? 100 : item.progress.percentage), 0) /
            items.length,
        )
      : 0;

  const activeProgress = items.filter((item) => item.status === "uploading" || item.status === "saving");
  const aggregateSpeed = activeProgress.map((item) => item.progress.speed).filter(Boolean).join(" · ");
  const aggregateEta = activeProgress.map((item) => item.progress.eta).find(Boolean);

  const startUpload = async () => {
    if (!uploadable.length || busy) return;
    setUploading(true);
    setUploadError(null);
    setNotice(null);

    try {
      const result = await onUpload(
        uploadable.map((item) => item.file as File),
        undefined,
        { originalQuality, folderId: folderId || null },
      );
      const summary: UploadV2ResultSummary = result || { failed: 0 };

      if (summary.failed > 0) {
        setUploadError(
          `${summary.failed} file${summary.failed === 1 ? "" : "s"} failed. Successful uploads were saved.`,
        );
        return;
      }

      if (summary.queued) {
        setNotice("Saved on this device. Uploads resume automatically when you are back online.");
        return;
      }

      if (summary.pending) {
        setNotice(
          `${summary.pending} file${summary.pending === 1 ? " is" : "s are"} still processing on the server. They will appear automatically.`,
        );
        window.setTimeout(() => {
          clear();
          onClose();
        }, 1800);
        return;
      }

      window.setTimeout(() => {
        clear();
        onClose();
      }, 500);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Upload failed");
      void refreshServerJobs();
    } finally {
      setUploading(false);
    }
  };

  const beginRetry = (clientId: string) => {
    setRetryTarget(clientId);
    retryInputRef.current?.click();
  };

  const handleRetryFile = async (incoming: FileList | null) => {
    const clientId = retryTarget;
    setRetryTarget(null);
    const file = incoming?.[0];
    if (!clientId || !file) return;
    if (file.size > getMaxUploadFileBytes()) {
      setUploadError(
        `This file exceeds the ${formatBytes(getMaxUploadFileBytes())} per-file limit.`,
      );
      return;
    }

    replaceFile(clientId, file);
    setUploading(true);
    setUploadError(null);
    setNotice(null);
    try {
      const result = await onUpload([file], undefined, { retryClientId: clientId, originalQuality });
      const summary: UploadV2ResultSummary = result || { failed: 0 };
      if (summary.failed > 0) {
        setUploadError("That file failed again. Check your connection and try once more.");
      } else if (summary.queued) {
        setNotice("Saved on this device. It will upload when you are back online.");
      } else if (summary.pending) {
        setNotice("The file is still processing on the server and will appear automatically.");
      } else {
        setNotice("Upload complete.");
        void refreshServerJobs();
      }
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const cancelServerJob = async (job: UploadJob) => {
    try {
      await cancelUploadV2Job(vaultId, job.jobId);
      setPendingJobs((current) => current.filter((candidate) => candidate.jobId !== job.jobId));
      const item = useUploadV2Store
        .getState()
        .items.find((candidate) => candidate.jobId === job.jobId);
      if (item) removeItem(item.clientId);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Could not cancel that upload");
    }
  };

  const close = () => {
    if (busy) return;
    clear();
    onClose();
  };

  return (
    <div className="flex h-dvh-app flex-col bg-vault-bg">
      <div className="safe-top flex min-h-14 flex-shrink-0 items-center gap-3 border-b border-vault-border px-page">
        <button
          onClick={close}
          disabled={busy}
          className="flex h-11 w-11 items-center justify-center text-vault-text transition-colors hover:bg-vault-elevated disabled:opacity-40"
        >
          <ArrowLeft size={20} />
        </button>
        <span className="flex-1 text-sm font-medium text-vault-text">Upload</span>
        {busy && (
          <span className="font-mono text-xs text-vault-muted">
            {globalPercent}%{aggregateSpeed ? ` · ${aggregateSpeed}` : ""}
            {aggregateEta ? ` · ${aggregateEta} left` : ""}
          </span>
        )}
      </div>

      {busy && (
        <div className="h-0.5 bg-vault-border">
          <div
            className="h-full bg-vault-accent transition-all duration-300"
            style={{ width: `${globalPercent}%` }}
          />
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-page pb-6 pt-6">
        {pendingJobs.length > 0 && (
          <div className="mb-4 border border-vault-border bg-vault-surface">
            <div className="flex items-center gap-2 border-b border-vault-border px-3 py-2.5">
              <CloudOff size={14} className="text-vault-muted" />
              <p className="text-[10px] font-semibold uppercase tracking-wider text-vault-muted">
                Pending on the server
              </p>
              <button
                onClick={() => void refreshServerJobs()}
                className="ml-auto flex h-11 w-11 items-center justify-center text-vault-muted transition-colors hover:text-vault-text"
                title="Refresh pending uploads"
                aria-label="Refresh pending uploads"
              >
                <RefreshCw size={13} />
              </button>
            </div>
            <div className="divide-y divide-vault-border">
              {pendingJobs.slice(0, 6).map((job) => (
                <div key={job.jobId} className="flex items-center gap-3 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs text-vault-text">{job.fileName}</p>
                    <p className="mt-0.5 text-[10px] text-vault-muted">
                      {job.status} · {formatBytes(job.bytesUploaded || 0)} / {formatBytes(job.fileSize)}
                    </p>
                  </div>
                  <button
                    onClick={() => void cancelServerJob(job)}
                    className="flex h-11 w-11 items-center justify-center text-vault-muted transition-colors hover:text-vault-danger"
                    title="Cancel upload"
                    aria-label="Cancel upload"
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
            <p className="border-t border-vault-border px-3 py-2 text-[10px] leading-relaxed text-vault-muted">
              Uploads from another device need the original file re-selected here. Uploads that
              already reached Cloudinary are finalized automatically.
            </p>
          </div>
        )}

        {!busy && (
          <>
            <UploadQualityToggle
              enabled={originalQuality}
              disabled={busy}
              onChange={(value) => {
                setOriginalQuality(value);
                setNotice(
                  value
                    ? "Original quality is on. Files will upload untouched — full resolution and original format."
                    : null,
                );
              }}
            />
            {folders.length > 0 && (
              <label className="mt-3 flex items-center gap-3 text-xs text-vault-muted">
                Save uploads to
                <select
                  value={folderId}
                  onChange={(event) => setFolderId(event.target.value)}
                  className="min-h-11 min-w-0 flex-1 border border-vault-border bg-vault-elevated px-3 text-sm text-vault-text"
                  aria-label="Upload folder"
                >
                  <option value="">Vault root</option>
                  {[...folders]
                    .sort((left, right) =>
                      getFolderPath(left, folders).localeCompare(getFolderPath(right, folders)),
                    )
                    .map((folder) => (
                    <option key={folder.folderId} value={folder.folderId}>
                      {getFolderPath(folder, folders)}
                    </option>
                    ))}
                </select>
              </label>
            )}

            <div
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                void handleFiles(event.dataTransfer.files);
              }}
              onClick={() => inputRef.current?.click()}
              className={`mt-3 cursor-pointer border border-dashed p-10 text-center transition-colors ${
                dragging ? "border-vault-text bg-vault-elevated" : "border-vault-border hover:border-vault-muted"
              }`}
            >
              <Upload size={24} className="mx-auto mb-3 text-vault-muted" />
              <p className="text-sm text-vault-text">Drop files here or click to browse</p>
              <p className="mt-1 text-xs text-vault-muted">
                JPG, PNG, GIF, HEIC, MP4, MOV · {formatBytes(getMaxUploadFileBytes())} max per file · uploads survive flaky connections
              </p>
              <input
                ref={inputRef}
                type="file"
                multiple
                accept="image/*,video/*,.heic,.heif"
                className="hidden"
                onChange={(event) => void handleFiles(event.target.files)}
              />
            </div>
          </>
        )}

        {items.length > 0 && (
          <div className="mt-4 space-y-1.5">
            {items.map((item) => (
              <div
                key={item.clientId}
                className={`flex items-center gap-3 border px-3 py-2.5 transition-colors ${
                  item.status === "error"
                    ? "border-vault-danger/30 bg-vault-danger/5"
                    : item.status === "done"
                      ? "border-vault-success/20"
                      : "border-vault-border"
                }`}
              >
                <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center overflow-hidden bg-vault-elevated">
                  {item.thumbnailUrl ? (
                    <img src={item.thumbnailUrl} alt="" className="h-full w-full object-cover" />
                  ) : item.mimeType.startsWith("video/") ? (
                    <FileVideo size={14} className="text-vault-muted" />
                  ) : (
                    <FileImage size={14} className="text-vault-muted" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs text-vault-text">{item.name}</p>
                  <div className="mt-0.5 flex items-center gap-2">
                    <p
                      className={`truncate text-[10px] ${
                        item.status === "error" ? "text-vault-danger" : "text-vault-muted"
                      }`}
                    >
                      {statusText(item)}
                    </p>
                    {item.serverJob && !item.file && (
                      <span className="flex-shrink-0 border border-vault-border px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-vault-muted">
                        other device
                      </span>
                    )}
                  </div>
                  {(item.status === "uploading" || item.status === "saving") && (
                    <div className="mt-1.5 h-0.5 overflow-hidden bg-vault-border">
                      <div
                        className="h-full bg-vault-accent transition-all duration-200"
                        style={{ width: `${item.progress.percentage}%` }}
                      />
                    </div>
                  )}
                  {item.status === "done" && (
                    <div className="mt-1.5 h-0.5 bg-vault-success/30">
                      <div className="h-full w-full bg-vault-success" />
                    </div>
                  )}
                </div>

                <div className="relative flex h-7 w-7 flex-shrink-0 items-center justify-center">
                  {item.status === "saving" && (
                    <div
                      className="h-5 w-5 animate-spin rounded-full border-2 border-vault-accent border-t-transparent"
                      style={{
                        opacity: item.status === "saving" ? 1 : 0,
                        transition: "opacity 0.2s ease",
                      }}
                      aria-label="Saving on server"
                    />
                  )}
                  {isBusyStatus(item.status) && item.status !== "saving" && (
                    <Loader2 size={14} className="animate-spin text-vault-accent" />
                  )}
                  {item.status === "processing" && (
                    <Loader2 size={14} className="animate-spin text-vault-muted" />
                  )}
                  {item.status === "done" && <Check size={14} className="text-vault-success" />}
                  {(item.status === "idle" || item.status === "queued") && (
                    <button
                      onClick={() => removeItem(item.clientId)}
                      className="flex h-full w-full items-center justify-center text-vault-muted transition-colors hover:text-vault-text"
                      title="Remove"
                    >
                      <X size={14} />
                    </button>
                  )}
                  {item.status === "error" && (
                    <button
                      onClick={() => beginRetry(item.clientId)}
                      className="text-vault-danger transition-opacity hover:opacity-70"
                      title="Re-select file and retry"
                    >
                      <RefreshCw size={14} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {uploadError && (
          <div className="mt-3 flex items-start gap-2 border border-vault-danger/25 bg-vault-danger/5 px-3 py-2">
            <AlertTriangle size={13} className="mt-0.5 flex-shrink-0 text-vault-danger" />
            <p className="text-xs text-vault-danger">{uploadError}</p>
          </div>
        )}
        {notice && (
          <p className="mt-3 border border-vault-border bg-vault-surface px-3 py-2 text-center text-xs text-vault-muted">
            {notice}
          </p>
        )}

        <div className="mt-auto flex gap-2 pt-5">
          <button
            onClick={close}
            disabled={busy}
            className="min-h-11 flex-1 border border-vault-border px-4 py-2 text-sm text-vault-text transition-colors hover:bg-vault-elevated disabled:opacity-30"
          >
            {busy ? "Uploading…" : "Close"}
          </button>
          <button
            onClick={() => void startUpload()}
            disabled={uploadable.length === 0 || busy}
            className="min-h-11 flex-1 bg-vault-accent px-4 py-2 text-sm font-medium text-vault-bg transition-opacity hover:opacity-90 disabled:opacity-30"
          >
            {busy
              ? `Uploading ${globalPercent}%`
              : `Upload ${uploadable.length} file${uploadable.length === 1 ? "" : "s"}`}
          </button>
        </div>
      </div>

      <input
        ref={retryInputRef}
        type="file"
        accept="image/*,video/*,.heic,.heif"
        className="hidden"
        onChange={(event) => {
          void handleRetryFile(event.target.files);
          event.target.value = "";
        }}
      />
    </div>
  );
}
