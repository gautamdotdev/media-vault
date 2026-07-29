import { useState, useCallback, useRef } from 'react';
import compress from 'browser-image-compression';
import { api, type UploadedMediaItem } from '@/lib/api';

export interface UploadProgress {
  fileIndex: number;
  percent: number;
  bytesLoaded: number;
  bytesTotal: number;
}

export interface UploadOptions {
  vaultId: string;
  folder?: string;
  maxSizeMB?: number;
  maxWidthOrHeight?: number;
  onProgress?: (progress: UploadProgress) => void;
  onComplete?: (result: { media: UploadedMediaItem[] }) => void;
  onError?: (error: Error, fileIndex: number) => void;
}

interface CompressionOptions {
  maxSizeMB: number;
  maxWidthOrHeight: number;
  useWebWorker: boolean;
  fileType: string;
}

export function useCloudinaryUpload() {
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<Record<number, number>>({});
  const abortControllerRef = useRef<AbortController | null>(null);

  const compressImage = useCallback(async (file: File, options: CompressionOptions): Promise<File> => {
    if (!file.type.startsWith('image/')) {
      return file;
    }

    try {
      const compressedBlob = await compress(file, {
        maxSizeMB: options.maxSizeMB,
        maxWidthOrHeight: options.maxWidthOrHeight,
        useWebWorker: options.useWebWorker,
        fileType: options.fileType,
        initialQuality: 0.85,
      });

      return new File([compressedBlob], file.name, {
        type: options.fileType,
        lastModified: Date.now(),
      });
    } catch (error) {
      console.error('Compression failed:', error);
      return file;
    }
  }, []);

  const uploadToCloudinary = useCallback(
    async (file: File, signature: any, _fileIndex: number): Promise<UploadedMediaItem> => {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('api_key', signature.api_key);
      formData.append('timestamp', signature.timestamp.toString());
      formData.append('signature', signature.signature);
      formData.append('folder', signature.folder);
      // resource_type is a URL path param, not a form field — handled via the upload URL
      // quality/fetch_format must NOT be appended here; they're transformation params
      // that Cloudinary includes in its string-to-sign, which would break signature validation

      const uploadUrl = `https://api.cloudinary.com/v1_1/${signature.cloud_name}/${signature.resource_type}/upload`;

      const response = await fetch(uploadUrl, {
        method: 'POST',
        body: formData,
        signal: abortControllerRef.current?.signal,
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({ message: 'Upload failed' }));
        throw new Error(error.message || `Upload failed: ${response.status}`);
      }

      const data = await response.json();

      return {
        id: data.asset_id || data.public_id,
        type: file.type.startsWith('video/') ? 'video' : 'image',
        name: file.name,
        size: formatFileSize(file.size),
        date: new Date().toISOString(),
        url: data.secure_url,
        public_id: data.public_id,
        duration: undefined,
        cloudinaryPublicId: data.public_id,
      };
    },
    []
  );

  const startUpload = useCallback(
    async (files: File[], options: UploadOptions): Promise<UploadedMediaItem[]> => {
      const { vaultId, folder = 'vaults', maxSizeMB = 1, maxWidthOrHeight = 1920, onProgress, onComplete, onError } = options;
      
      setUploading(true);
      abortControllerRef.current = new AbortController();
      const results: UploadedMediaItem[] = [];

      try {
        // Get upload signature
        const signature = await api.getUploadSignature({ folder, resourceType: 'auto' });

        for (let i = 0; i < files.length; i++) {
          const file = files[i];

          // Update progress
          setProgress((prev) => ({ ...prev, [i]: 0 }));
          onProgress?.({ fileIndex: i, percent: 0, bytesLoaded: 0, bytesTotal: file.size });

          // Compress image if needed
          let processedFile = file;
          if (file.type.startsWith('image/')) {
            processedFile = await compressImage(file, {
              maxSizeMB,
              maxWidthOrHeight,
              useWebWorker: true,
              fileType: file.type,
            });
          }

          // Upload to Cloudinary
          const uploadedMedia = await uploadToCloudinary(processedFile, signature, i);
          results.push(uploadedMedia);

          // Update progress
          setProgress((prev) => ({ ...prev, [i]: 100 }));
          onProgress?.({ fileIndex: i, percent: 100, bytesLoaded: file.size, bytesTotal: file.size });
        }

        // Add media references to vault in backend
        if (results.length > 0) {
          await api.addMediaToVault(vaultId, results);
        }

        onComplete?.({ media: results });
        return results;
      } catch (error) {
        const err = error instanceof Error ? error : new Error('Upload failed');
        onError?.(err, -1);
        throw err;
      } finally {
        setUploading(false);
        setProgress({});
        abortControllerRef.current = null;
      }
    },
    [compressImage, uploadToCloudinary]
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

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}