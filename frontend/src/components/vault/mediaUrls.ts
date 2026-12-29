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
export function videoPosterUrl(url: string, width: number, height = width): string | null {
  const full = absoluteMediaUrl(url);
  if (!full || !isTransformableCloudinaryUrl(full)) return null;
  if (!/\/video\/upload\//i.test(full)) return null;

  const [base, suffix = ''] = full.split(/(?=[?#])/, 2);
  const withJpg = base.replace(/\.[a-z0-9]+$/i, '.jpg');
  return withTransform(withJpg, `so_auto,c_fill,w_${width},h_${height},q_auto,f_jpg`) + suffix;
}
