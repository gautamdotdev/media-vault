import { useState, useEffect } from 'react';
import { Play } from 'lucide-react';
import type { MediaItem } from './types';

/**
 * Rewrites a Cloudinary HEIC/HEIF URL to serve as JPEG via Cloudinary's
 * server-side transformation (f_jpg,q_auto). This is far more reliable than
 * client-side libheif conversion which fails on many HEIC encodings.
 *
 * Input:  https://res.cloudinary.com/<cloud>/image/upload/v123/folder/file.heic
 * Output: https://res.cloudinary.com/<cloud>/image/upload/f_jpg,q_auto/v123/folder/file.heic
 */
function toDisplayUrl(url: string, fileName: string): string {
  const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
  const fullUrl = url.startsWith('http') || url.startsWith('blob:') ? url : `${apiBase}${url}`;

  const isHeic = /\.(heic|heif)$/i.test(fileName);
  const isCloudinary = fullUrl.includes('res.cloudinary.com');

  if (isHeic && isCloudinary) {
    // Insert f_jpg,q_auto transformation after /upload/
    return fullUrl.replace(
      /\/upload\//,
      '/upload/f_jpg,q_auto/'
    );
  }

  return fullUrl;
}

export function VaultImage({ media, className, onClick }: { media: MediaItem; className?: string; onClick?: (e: React.MouseEvent) => void }) {
  const displayUrl = media.url ? toDisplayUrl(media.url, media.name) : null;

  if (!displayUrl) {
    return <div className={`bg-vault-elevated animate-pulse ${className}`} />;
  }

  return (
    <img
      src={displayUrl}
      alt={media.name}
      className={className}
      loading="lazy"
      onClick={onClick}
      onError={(e) => {
        // Last-resort fallback: try stripping any transformation and requesting auto format
        const target = e.target as HTMLImageElement;
        if (!target.dataset.fallback && displayUrl.includes('cloudinary')) {
          target.dataset.fallback = '1';
          target.src = displayUrl.replace(/\/upload\/[^/]+\//, '/upload/f_auto,q_auto/');
        }
      }}
    />
  );
}


/** Extracts a thumbnail from the first seekable frame of a video URL */
export function VaultVideoThumb({ media, className, onClick }: { media: MediaItem; className?: string; onClick?: (e: React.MouseEvent) => void }) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!media.url) { setFailed(true); return; }
    const isAbsolute = media.url.startsWith('http') || media.url.startsWith('blob:');
    const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
    const fullUrl = isAbsolute ? media.url : `${apiBase}${media.url}`;

    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    const cleanup = () => {
      video.src = '';
      video.load();
    };

    video.addEventListener('loadedmetadata', () => {
      // Seek to 1s or 10% into the video, whichever is smaller
      video.currentTime = Math.min(1, video.duration * 0.1);
    });

    video.addEventListener('seeked', () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth || 320;
        canvas.height = video.videoHeight || 180;
        const ctx = canvas.getContext('2d');
        if (!ctx) { setFailed(true); cleanup(); return; }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        setThumbUrl(canvas.toDataURL('image/jpeg', 0.7));
      } catch {
        setFailed(true);
      }
      cleanup();
    });

    video.addEventListener('error', () => { setFailed(true); cleanup(); });

    video.src = fullUrl;

    return () => {
      cleanup();
      if (thumbUrl) URL.revokeObjectURL(thumbUrl);
    };
  }, [media.url]);

  if (failed || !thumbUrl) {
    return (
      <div className={`flex items-center justify-center bg-vault-elevated ${className}`} onClick={onClick}>
        <Play size={20} className="text-vault-muted" />
      </div>
    );
  }

  return (
    <img
      src={thumbUrl}
      alt={media.name}
      className={className}
      onClick={onClick}
    />
  );
}
