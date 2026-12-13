/**
 * The player's profile photo: picked once, shrunk to a small square, and kept
 * in this browser's localStorage next to the name and color, so it is there
 * every visit without asking again. It never touches the game sim; other
 * players get it straight over the connection (net/photos.ts).
 */
import { isNativeApp } from './native';

/**
 * Photos are off in the iOS and Android apps: the stores treat photos shown to other players as user content
 * that needs reporting and blocking tools, which the game doesn't have yet. There you can't add one, and other
 * players' photos aren't shown. The website keeps them.
 */
export const photosAllowed = () => !isNativeApp();

export const PHOTO_SIZE = 128; // px, square
const KEY = 'snipefight:photo';
/** Largest data URL we keep or accept from another player (a 128px photo is usually 5-12 KB). */
export const PHOTO_MAX_CHARS = 60_000;
const PHOTO_RE = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/]+=*$/;

/** A photo string that is safe to put in an <img src>: a small base64 image, nothing else. */
export const isPhoto = (v: unknown): v is string => typeof v === 'string' && v.length <= PHOTO_MAX_CHARS && PHOTO_RE.test(v);

export function loadPhoto(): string | null {
  try { const p = localStorage.getItem(KEY); return isPhoto(p) ? p : null; } catch { return null; }
}

export function savePhoto(photo: string | null) {
  try { if (photo) localStorage.setItem(KEY, photo); else localStorage.removeItem(KEY); } catch { /* not saved, still used this session */ }
}

/** Crop the middle square of an image file and shrink it to PHOTO_SIZE. WebP where the browser can encode it, else JPEG. */
export async function photoFromFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('That file is not an image.');
  const img = await loadImage(file);
  const side = Math.min(img.width, img.height);
  if (!side) throw new Error('Could not read that image.');
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PHOTO_SIZE;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, PHOTO_SIZE, PHOTO_SIZE);
  if ('close' in img) img.close();
  for (const q of [0.82, 0.65, 0.5]) {
    let url = canvas.toDataURL('image/webp', q);
    if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/jpeg', q);
    if (isPhoto(url)) return url;
  }
  throw new Error('Could not shrink that image. Try another one.');
}

async function loadImage(file: File): Promise<ImageBitmap | HTMLImageElement> {
  // createImageBitmap honors EXIF rotation from phone cameras.
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* fall back */ }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } catch { throw new Error('Could not read that image.'); } finally { URL.revokeObjectURL(url); }
}
