import { memo, useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import type { MediaItem } from './types';

/**
 * Cloudinary delivery helpers.
 *
 * Stored media URLs point at the original asset. Loading those in a grid means
 * downloading multi-megabyte photos (and a full video decode per card) on a
 * phone. Everything below rewrites the URL so Cloudinary does the resizing and
 * format negotiation instead of the browser.
 */

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const CLOUDINARY_UPLOAD =
  /^(https?:\/\/res\.cloudinary\.com\/[^/]+\/(?:image|video)\/upload\/)(.+)$/i;

export function absoluteMediaUrl(url: string): string {
  if (!url) return '';
  return url.startsWith('http') || url.startsWith('blob:') || url.startsWith('data:')
    ? url
    : `${API_BASE}${url.startsWith('/') ? '' : '/'}${url}`;
}

/** Signed/authenticated URLs must stay untouched: adding transforms breaks the signature. */
export function isTransformableCloudinaryUrl(url: string): boolean {
  if (!CLOUDINARY_UPLOAD.test(url)) return false;
  return !/\/(?:authenticated|download)\//i.test(url);
}

function withTransform(url: string, transform: string): string {
  const match = url.match(CLOUDINARY_UPLOAD);
  if (!match) return url;
  return `${match[1]}${transform}/${match[2]}`;
}

function isHeic(name: string, url: string): boolean {
  return /\.(heic|heif)(?:$|[?#])/i.test(name) || /\.(heic|heif)(?:$|[?#])/i.test(url);
}

export interface ImageSize {
  /** Target width in CSS pixels; also the srcset base. */
  width: number;
  /** When set the image is cropped to this width/height box. */
  height?: number;
  crop?: 'fill' | 'limit';
}

export function imageUrl(url: string, name: string, size: ImageSize): string {
  const full = absoluteMediaUrl(url);
  if (!full || !isTransformableCloudinaryUrl(full)) return full;

  const crop = size.crop ?? (size.height ? 'fill' : 'limit');
  const transform = [
    `c_${crop}`,
    `w_${size.width}`,
    size.height ? `h_${size.height}` : null,
    'q_auto',
    // HEIC/HEIF cannot be decoded by every browser, so force JPEG for those.
    `f_${isHeic(name, full) ? 'jpg' : 'auto'}`,
  ]
    .filter(Boolean)
    .join(',');

  return withTransform(full, transform);
}

export function imageSrcSet(
  url: string,
  name: string,
  widths: number[],
  crop: ImageSize['crop'] = 'fill',
): string | undefined {
  const full = absoluteMediaUrl(url);
  if (!full || !isTransformableCloudinaryUrl(full)) return undefined;

  return widths
    .map((width) => `${imageUrl(url, name, { width, height: width, crop })} ${width}w`)
    .join(', ');
}

/**
 * Cloudinary can render a video frame server-side, so a grid of videos costs a
 * few KB of JPEG instead of downloading and seeking each video.
 */
export function videoPosterUrl(url: string, width: number): string | null {
  const full = absoluteMediaUrl(url);
  if (!full || !isTransformableCloudinaryUrl(full)) return null;
  if (!/\/video\/upload\//i.test(full)) return null;

  const [base, suffix = ''] = full.split(/(?=[?#])/, 2);
  const withJpg = base.replace(/\.[a-z0-9]+$/i, '.jpg');
  return withTransform(withJpg, `so_auto,c_fill,w_${width},h_${width},q_auto,f_jpg`) + suffix;
}

const IMAGE_SIZES = [160, 320, 480, 720];

export const VaultImage = memo(function VaultImage({
  media,
  className,
  onClick,
  sizes = '(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw',
  width = 480,
  crop = 'fill',
  priority = false,
}: {
  media: MediaItem;
  className?: string;
  onClick?: (e: React.MouseEvent) => void;
  sizes?: string;
  width?: number;
  crop?: ImageSize['crop'];
  priority?: boolean;
}) {
  const [attempt, setAttempt] = useState<'transformed' | 'original' | 'failed'>('transformed');

  useEffect(() => {
    setAttempt('transformed');
  }, [media.url]);

  if (!media.url) {
    return <div className={`bg-vault-elevated animate-pulse ${className ?? ''}`} />;
  }

  const source =
    attempt === 'original'
      ? absoluteMediaUrl(media.url)
      : imageUrl(media.url, media.name, { width, height: width, crop });

  if (attempt === 'failed') {
    return (
      <div className={`flex items-center justify-center bg-vault-elevated ${className ?? ''}`}>
        <Play size={16} className="text-vault-muted" />
      </div>
    );
  }

  return (
    <img
      src={source}
      srcSet={attempt === 'transformed' ? imageSrcSet(media.url, media.name, IMAGE_SIZES, crop) : undefined}
      sizes={sizes}
      alt={media.name}
      className={className}
      width={width}
      height={width}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={priority ? 'high' : 'auto'}
      draggable={false}
      onClick={onClick}
      onError={() => setAttempt((current) => (current === 'transformed' ? 'original' : 'failed'))}
    />
  );
});

function canvasVideoThumbnail(url: string, size: number): Promise<string | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    let settled = false;
    const finish = (value: string | null) => {
      if (settled) return;
      settled = true;
      video.removeAttribute('src');
      video.load();
      resolve(value);
    };

    video.addEventListener('loadedmetadata', () => {
      try {
        video.currentTime = Math.min(1, Math.max(0.1, (video.duration || 1) * 0.1));
      } catch {
        finish(null);
      }
    });
    video.addEventListener('seeked', () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return finish(null);
        const side = Math.min(video.videoWidth || size, video.videoHeight || size);
        ctx.drawImage(
          video,
          ((video.videoWidth || side) - side) / 2,
          ((video.videoHeight || side) - side) / 2,
          side,
          side,
          0,
          0,
          size,
          size,
        );
        finish(canvas.toDataURL('image/jpeg', 0.72));
      } catch {
        finish(null);
      }
    });
    video.addEventListener('error', () => finish(null));
    video.src = url;
  });
}

const VaultVideoThumbImpl = function VaultVideoThumb({
  media,
  className,
  onClick,
  width = 480,
}: {
  media: MediaItem;
  className?: string;
  onClick?: (e: React.MouseEvent) => void;
  width?: number;
}) {
  const poster = media.url ? videoPosterUrl(media.url, width) : null;
  const [posterFailed, setPosterFailed] = useState(false);
  const [fallback, setFallback] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  // Only pay for client-side frame extraction when Cloudinary cannot provide a
  // poster (blob URLs, non-Cloudinary storage, or a failed poster request).
  useEffect(() => {
    if ((poster && !posterFailed) || !media.url || failed) return;
    let cancelled = false;
    void canvasVideoThumbnail(absoluteMediaUrl(media.url), 256).then((thumb) => {
      if (cancelled) return;
      if (thumb) setFallback(thumb);
      else setFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [poster, posterFailed, media.url, failed]);

  const source = poster && !posterFailed ? poster : fallback;

  if (!source || failed) {
    return (
      <div className={`flex items-center justify-center bg-vault-elevated ${className ?? ''}`} onClick={onClick}>
        <Play size={20} className="text-vault-muted" />
      </div>
    );
  }

  return (
    <img
      src={source}
      alt={media.name}
      className={className}
      width={width}
      height={width}
      loading="lazy"
      decoding="async"
      draggable={false}
      onClick={onClick}
      onError={() => {
        if (poster && !posterFailed) setPosterFailed(true);
        else setFailed(true);
      }}
    />
  );
};

export const VaultVideoThumb = memo(VaultVideoThumbImpl);

/** Card thumbnail for the shared (public) view, sized for a 2-column phone grid. */
export function sharedThumbnailUrl(url: string, name: string): string {
  return imageUrl(url, name, { width: 640, height: 640, crop: 'fill' });
}
