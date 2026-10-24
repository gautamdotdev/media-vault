import { useState, useCallback, useRef } from "react";
import { api, type UploadedMediaItem } from "@/lib/api";
import { uploadFilesToCloudinary } from "@/lib/cloudinaryUpload";

export interface UploadProgress {
  fileIndex: number;
  percent: number;
  bytesLoaded: number;
  bytesTotal: number;
}

export interface UploadOptions {
  vaultId: string;
  onProgress?: (progress: UploadProgress) => void;
  onComplete?: (result: { media: UploadedMediaItem[] }) => void;
  onError?: (error: Error, fileIndex: number) => void;
}

export function useCloudinaryUpload() {
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<Record<number, number>>({});
  const abortControllerRef = useRef<AbortController | null>(null);

  const startUpload = useCallback(
    async (files: File[], options: UploadOptions): Promise<UploadedMediaItem[]> => {
      setUploading(true);
      abortControllerRef.current = new AbortController();

      try {
        const result = await uploadFilesToCloudinary({
          files,
          vaultId: options.vaultId,
          signal: abortControllerRef.current.signal,
          onProgress: (fileIndex, _stage, fileProgress) => {
            setProgress((prev) => ({ ...prev, [fileIndex]: fileProgress.percentage }));
            options.onProgress?.({
              fileIndex,
              percent: fileProgress.percentage,
              bytesLoaded: fileProgress.loaded,
              bytesTotal: fileProgress.total,
            });
          },
        });

        if (result.failed.length) {
          result.failed.forEach(({ error, fileIndex }) => options.onError?.(error, fileIndex));
        }

        const media: UploadedMediaItem[] = result.media.map((item) => ({ ...item }));
        if (media.length) {
          await api.addMediaToVault(options.vaultId, media);
        }

        options.onComplete?.({ media });
        return media;
      } finally {
        setUploading(false);
        setProgress({});
        abortControllerRef.current = null;
      }
    },
    [],
  );

  const cancelUpload = useCallback(() => {
    abortControllerRef.current?.abort();
    setUploading(false);
    setProgress({});
  }, []);

  return {
    uploading,
    progress,
    startUpload,
    cancelUpload,
  };
}
