import { memo, useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { absoluteMediaUrl, imageSrcSet, imageUrl, videoPosterUrl, type ImageSize } from './mediaUrls';
import type { MediaItem } from './types';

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
  // Keyed by URL so a tile reused for a different photo starts from the
  // transformed URL again without a state-resetting effect.
  const [loadState, setLoadState] = useState<{ url: string; attempt: 'transformed' | 'original' | 'failed' }>(
    () => ({ url: media.url ?? '', attempt: 'transformed' }),
  );
  const attempt = loadState.url === (media.url ?? '') ? loadState.attempt : 'transformed';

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
      onError={() =>
        setLoadState({
          url: media.url ?? '',
          attempt: attempt === 'transformed' ? 'original' : 'failed',
        })
      }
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
