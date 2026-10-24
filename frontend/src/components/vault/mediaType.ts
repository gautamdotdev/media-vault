import type { MediaItem } from './types';

export function isImageMedia(m: MediaItem): boolean {
  return m.type === 'image' || /\.(heic|heif|jpg|jpeg|png|gif|webp)$/i.test(m.name);
}

export function isVideoMedia(m: MediaItem): boolean {
  return m.type === 'video' || /\.(mp4|mov|webm|avi)$/i.test(m.name);
}
