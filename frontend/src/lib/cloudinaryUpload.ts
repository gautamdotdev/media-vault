import * as Compression from 'browser-image-compression';

export interface CloudinaryUploadParams {
  signature: string;
  timestamp: number;
  api_key: string;
  cloud_name: string;
  folder: string;
  resource_type: string;
}

export interface UploadProgress {
  loaded: number;
  total: number;
  percentage: number;
}

export interface UploadedMedia {
  id: string;
  type: 'image' | 'video';
  name: string;
  size: string;
  date: string;
  url: string;
  public_id: string;
  duration?: string;
  cloudinaryPublicId: string;
}

const MAX_DIMENSION = 1920;

export async function compressImage(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) {
    return file;
  }

  const options = {
    maxSizeMB: 1,
    maxWidthOrHeight: MAX_DIMENSION,
    useWebWorker: true,
    fileType: 'image/webp',
    initialQuality: 0.8,
  };

  try {
    const compressedFile = await Compression.default(file, options);
    return compressedFile;
  } catch (error) {
    console.error('Compression failed:', error);
    return file;
  }
}

export async function compressVideo(file: File): Promise<File> {
  return file;
}

export async function compressFile(file: File): Promise<File> {
  if (file.type.startsWith('image/')) {
    return compressImage(file);
  }
  if (file.type.startsWith('video/')) {
    return compressVideo(file);
  }
  return file;
}

export async function uploadToCloudinary(
  file: File,
  params: CloudinaryUploadParams,
  onProgress?: (progress: UploadProgress) => void,
  signal?: AbortSignal
): Promise<{ secure_url: string; public_id: string; resource_type: string }> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('api_key', params.api_key);
  formData.append('timestamp', params.timestamp.toString());
  formData.append('signature', params.signature);
  formData.append('folder', params.folder);
  formData.append('resource_type', params.resource_type);
  formData.append('quality', 'auto');
  formData.append('fetch_format', 'auto');

  const uploadUrl = `https://api.cloudinary.com/v1_1/${params.cloud_name}/${params.resource_type}/upload`;

  const xhr = new XMLHttpRequest();

  return new Promise((resolve, reject) => {
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress({
          loaded: event.loaded,
          total: event.total,
          percentage: Math.round((event.loaded / event.total) * 100),
        });
      }
    });

    xhr.addEventListener('load', () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const response = JSON.parse(xhr.responseText);
          resolve({
            secure_url: response.secure_url,
            public_id: response.public_id,
            resource_type: response.resource_type,
          });
        } catch {
          reject(new Error('Failed to parse Cloudinary response'));
        }
      } else {
        let errorMessage = `Upload failed (${xhr.status})`;
        try {
          const error = JSON.parse(xhr.responseText);
          errorMessage = error.error?.message || errorMessage;
        } catch { }
        reject(new Error(errorMessage));
      }
    });

    xhr.addEventListener('error', () => {
      reject(new Error('Network error during upload'));
    });

    xhr.addEventListener('abort', () => {
      reject(new Error('Upload aborted'));
    });

    if (signal) {
      signal.addEventListener('abort', () => {
        xhr.abort();
      });
    }

    xhr.open('POST', uploadUrl);
    xhr.send(formData);
  });
}

export async function uploadFilesToCloudinary(
  files: File[],
  params: CloudinaryUploadParams,
  onProgress?: (fileIndex: number, progress: UploadProgress) => void,
  signal?: AbortSignal
): Promise<UploadedMedia[]> {
  const results: UploadedMedia[] = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    
    try {
      const compressedFile = await compressFile(file);
      
      const uploadResult = await uploadToCloudinary(
        compressedFile,
        params,
        (progress) => onProgress?.(i, progress),
        signal
      );

      const isVideo = file.type.startsWith('video/');
      const formattedSize = formatFileSize(compressedFile.size);
      const duration = isVideo ? await getVideoDuration(compressedFile) : undefined;

      results.push({
        id: crypto.randomUUID(),
        type: isVideo ? 'video' : 'image',
        name: file.name,
        size: formattedSize,
        date: new Date().toISOString(),
        url: uploadResult.secure_url,
        public_id: uploadResult.public_id,
        duration,
        cloudinaryPublicId: uploadResult.public_id,
      });
    } catch (error) {
      console.error(`Failed to upload ${file.name}:`, error);
      throw error;
    }
  }

  return results;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function getVideoDuration(file: File): Promise<string | undefined> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.src = url;
    video.addEventListener('loadedmetadata', () => {
      URL.revokeObjectURL(url);
      const duration = video.duration;
      const minutes = Math.floor(duration / 60);
      const seconds = Math.floor(duration % 60);
      resolve(`${minutes}:${seconds.toString().padStart(2, '0')}`);
    });
    video.addEventListener('error', () => {
      URL.revokeObjectURL(url);
      resolve(undefined);
    });
  });
}