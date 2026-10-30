import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X, ChevronLeft, ChevronRight, Play, Pause,
  Volume2, VolumeX, Maximize2,
} from 'lucide-react';
import { TransformWrapper, TransformComponent } from 'react-zoom-pan-pinch';
import { absoluteMediaUrl, imageUrl } from './mediaUrls';
import type { MediaItem } from './types';

interface MediaPreviewProps {
  item: MediaItem;
  onClose: () => void;
  onNext?: () => void;
  onPrev?: () => void;
  hasNext: boolean;
  hasPrev: boolean;
  currentIndex: number;
  totalCount: number;
}


/**
 * Preview images are capped at 1600px and delivered as q_auto/f_auto, so a
 * 12MP phone photo is not downloaded at full resolution just to be displayed.
 * Signed (authenticated) URLs fall through unchanged.
 */
function toDisplayUrl(url: string, fileName: string): string {
  return imageUrl(url, fileName, { width: 1600, crop: 'limit' });
}

function VaultImagePreview({ media }: { media: MediaItem }) {
  const [error, setError] = useState(false);

  if (!media.url) {
    return (
      <div className="flex flex-col items-center gap-3 text-white/40">
        <p className="text-sm">No image URL</p>
      </div>
    );
  }

  const displayUrl = toDisplayUrl(media.url, media.name);

  if (error) {
    return (
      <div className="flex flex-col items-center gap-3 text-white/40">
        <p className="text-sm">Unable to load image</p>
        <p className="text-xs font-mono">{media.name}</p>
      </div>
    );
  }

  return (
    <TransformWrapper
      key={media.id}
      initialScale={1}
      minScale={1}
      maxScale={5}
      centerOnInit
      wheel={{ step: 0.1 }}
      pinch={{ step: 1 }}
      doubleClick={{ mode: 'toggle' }}
    >
      <TransformComponent
        wrapperClass="!w-full !h-full"
        contentClass="!w-full !h-full flex items-center justify-center"
      >
        <img
          src={displayUrl}
          alt={media.name}
          className="max-h-full max-w-full object-contain"
          draggable={false}
          decoding="async"
          onError={(e) => {
            const target = e.target as HTMLImageElement;
            if (!target.dataset.fallback && media.url) {
              target.dataset.fallback = '1';
              target.src = absoluteMediaUrl(media.url);
            } else {
              setError(true);
            }
          }}
        />
      </TransformComponent>
    </TransformWrapper>
  );
}



function VaultVideoPreview({ media }: { media: MediaItem }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const controlsTimeoutRef = useRef<any>(null);

  const togglePlay = () => {
    if (videoRef.current) {
      if (isPlaying) {
        videoRef.current.pause();
      } else {
        videoRef.current.play();
      }
      setIsPlaying(!isPlaying);
    }
  };

  const handleTimeUpdate = () => {
    if (videoRef.current) {
      const p = (videoRef.current.currentTime / videoRef.current.duration) * 100;
      setProgress(p);
    }
  };

  const handleProgressClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (videoRef.current) {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const p = x / rect.width;
      videoRef.current.currentTime = p * videoRef.current.duration;
    }
  };

  const handleMouseMove = () => {
    setShowControls(true);
    if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    controlsTimeoutRef.current = setTimeout(() => {
      if (isPlaying) setShowControls(false);
    }, 3000);
  };

  useEffect(() => {
    const video = videoRef.current;
    if (video) {
      const onPlay = () => setIsPlaying(true);
      const onPause = () => setIsPlaying(false);
      video.addEventListener('play', onPlay);
      video.addEventListener('pause', onPause);
      return () => {
        video.removeEventListener('play', onPlay);
        video.removeEventListener('pause', onPause);
      };
    }
  }, []);

  const isAbsolute = (media.url || "").startsWith('http') || (media.url || "").startsWith('blob:');
  const apiBase = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");
  const fullUrl = isAbsolute ? (media.url || "") : `${apiBase}${media.url || ""}`;

  return (
    <div 
      className="relative w-full h-full flex items-center justify-center group"
      onMouseMove={handleMouseMove}
      onClick={(e) => { e.stopPropagation(); togglePlay(); }}
    >
      <video
        ref={videoRef}
        src={fullUrl}
        className="max-h-full max-w-full pointer-events-none"
        onTimeUpdate={handleTimeUpdate}
        playsInline
        autoPlay
        muted={isMuted}
      />

      <AnimatePresence>
        {showControls && (
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className="absolute bottom-[max(24px,env(safe-area-inset-bottom))] left-1/2 z-[80] flex w-[90%] max-w-2xl -translate-x-1/2 flex-col gap-4 rounded-2xl border border-white/10 bg-black/40 p-4 backdrop-blur-xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Progress Bar */}
            <div 
              className="h-1.5 w-full bg-white/20 rounded-full cursor-pointer relative group/progress"
              onClick={handleProgressClick}
            >
              <div 
                className="absolute inset-y-0 left-0 bg-vault-accent rounded-full transition-all duration-100"
                style={{ width: `${progress}%` }}
              />
              <div 
                className="absolute top-1/2 -translate-y-1/2 w-3 h-3 bg-white rounded-full opacity-0 group-hover/progress:opacity-100 transition-opacity"
                style={{ left: `${progress}%` }}
              />
            </div>

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <button onClick={togglePlay} aria-label={isPlaying ? "Pause" : "Play"} className="flex h-11 w-11 items-center justify-center text-white transition-colors hover:text-vault-accent">
                  {isPlaying ? <Pause size={24} fill="currentColor" /> : <Play size={24} fill="currentColor" />}
                </button>
                <div className="flex items-center gap-2 group/volume">
                  <button onClick={() => setIsMuted(!isMuted)} aria-label={isMuted ? "Unmute" : "Mute"} className="flex h-11 w-11 items-center justify-center text-white transition-colors hover:text-vault-accent">
                    {isMuted || volume === 0 ? <VolumeX size={20} /> : <Volume2 size={20} />}
                  </button>
                  <input 
                    type="range" 
                    min="0" 
                    max="1" 
                    step="0.1" 
                    value={isMuted ? 0 : volume} 
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      setVolume(v);
                      if (videoRef.current) videoRef.current.volume = v;
                      if (v > 0) setIsMuted(false);
                    }}
                    className="w-0 group-hover/volume:w-20 transition-all duration-300 accent-vault-accent h-1"
                  />
                </div>
                <span className="text-[10px] font-mono text-white/60">
                  {videoRef.current ? 
                    `${Math.floor(videoRef.current.currentTime / 60)}:${Math.floor(videoRef.current.currentTime % 60).toString().padStart(2, '0')} / ${Math.floor(videoRef.current.duration / 60)}:${Math.floor(videoRef.current.duration % 60).toString().padStart(2, '0')}` 
                    : '0:00 / 0:00'
                  }
                </span>
              </div>

              <div className="flex items-center gap-4">
                <button 
                  onClick={() => videoRef.current?.requestFullscreen()} 
                  aria-label="Enter fullscreen"
                  className="flex h-11 w-11 items-center justify-center text-white transition-colors hover:text-vault-accent"
                >
                  <Maximize2 size={20} />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {!isPlaying && !showControls && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/20">
          <div className="w-20 h-20 rounded-full bg-white/10 backdrop-blur-md flex items-center justify-center border border-white/20 animate-pulse">
            <Play size={40} fill="white" className="text-white ml-2" />
          </div>
        </div>
      )}
    </div>
  );
}

export function MediaPreview({ item, onClose, onNext, onPrev, hasNext, hasPrev, currentIndex, totalCount }: MediaPreviewProps) {
  const isImage = item.type === 'image' || /\.(heic|heif|jpg|jpeg|png|gif|webp)$/i.test(item.name);
  const isVideo = item.type === 'video' || /\.(mp4|mov|webm|avi)$/i.test(item.name);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
    const handler = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName.toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable) return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'ArrowRight' && hasNext) {
        event.preventDefault();
        onNext?.();
      } else if (event.key === 'ArrowLeft' && hasPrev) {
        event.preventDefault();
        onPrev?.();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose, onNext, onPrev, hasNext, hasPrev]);

  return (
    <motion.div 
      role="dialog"
      aria-modal="true"
      aria-label={item.name}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      className="fixed inset-0 z-[100] flex h-dvh items-center justify-center overflow-hidden bg-[#050505]/95 backdrop-blur-2xl"
    >
      {/* Top Header */}
      <div className="safe-top absolute inset-x-0 top-0 z-[110] flex min-h-16 items-center justify-between gap-4 bg-gradient-to-b from-black/60 to-transparent px-page py-3">
        <div className="flex flex-col">
          <h3 className="text-sm font-medium text-white/90 truncate max-w-[200px] sm:max-w-md">{item.name}</h3>
          <p className="text-[10px] text-white/40 font-mono tracking-wider uppercase">
            {currentIndex + 1} of {totalCount} • {item.size}
          </p>
        </div>
        
        <button 
          ref={closeRef}
          onClick={onClose}
          aria-label="Close preview"
          className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-white/5 text-white/60 transition-all hover:bg-white/10 hover:text-white"
        >
          <X size={20} />
        </button>
      </div>

      {/* Navigation Buttons */}
      <div className="absolute inset-y-0 left-0 w-24 flex items-center justify-center z-[110] pointer-events-none">
        {hasPrev && (
          <button 
            onClick={(e) => { e.stopPropagation(); onPrev?.(); }}
            aria-label="Previous item"
            className="pointer-events-auto flex h-12 w-12 items-center justify-center rounded-full bg-white/5 text-white/40 transition-all hover:bg-white/10 hover:text-white"
          >
            <ChevronLeft size={24} />
          </button>
        )}
      </div>

      <div className="absolute inset-y-0 right-0 w-24 flex items-center justify-center z-[110] pointer-events-none">
        {hasNext && (
          <button 
            onClick={(e) => { e.stopPropagation(); onNext?.(); }}
            aria-label="Next item"
            className="pointer-events-auto flex h-12 w-12 items-center justify-center rounded-full bg-white/5 text-white/40 transition-all hover:bg-white/10 hover:text-white"
          >
            <ChevronRight size={24} />
          </button>
        )}
      </div>

      {/* Main Content Area */}
      <div className="w-full h-full flex items-center justify-center">
        {isImage ? (
          <VaultImagePreview media={item} />
        ) : isVideo ? (
          <VaultVideoPreview media={item} />
        ) : (
          <div className="flex flex-col items-center gap-4 text-white/40">
            <div className="w-20 h-20 rounded-full bg-white/5 flex items-center justify-center border border-white/10">
              <Play size={40} />
            </div>
            <p className="text-sm font-medium tracking-widest uppercase">Format not supported for preview</p>
            <p className="text-xs">{item.name}</p>
          </div>
        )}
      </div>

      {/* Bottom Thumbnails Strip (Optional Enhancement) */}
      {/* ... could add a small horizontal list of thumbs here for premium feel ... */}
    </motion.div>
  );
}
