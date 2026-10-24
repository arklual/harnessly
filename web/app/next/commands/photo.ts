// What a phone hands over before it goes to the machine: a photo in HEIC/HEIF (the iPhone's own format, which the agents
// do not read) becomes a JPEG on the phone, and a file past the machine's limit is refused before a byte is sent.

import type { Limits } from '@/next/protocol/v2';

/** The pictures the runtime takes as pictures (internal/wire imageMimes); any other type is a file there. */
const PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;

/** The longest side of a converted photo: a phone canvas holds ~16 million pixels, 4096 x 3072 is under that. */
const LONGEST_SIDE = 4096;
const JPEG_QUALITY = 0.9;

export const isPicture = (type: string): boolean => (PICTURE_TYPES as readonly string[]).includes(type);

/** A photo in HEIC/HEIF; the type is empty for it on some systems, so the name says too. */
export const isHeic = (file: { type: string; name?: string }): boolean =>
  /^image\/hei[cf](-sequence)?$/i.test(file.type) || /\.hei[cf]$/i.test(file.name ?? '');

/** The limit in bytes the machine sets for this file, and whether it counts as a picture. */
export const limitFor = (file: { type: string }, limits: Pick<Limits, 'maxImageBytes' | 'maxFileBytes'>) =>
  isPicture(file.type)
    ? { picture: true as const, bytes: limits.maxImageBytes }
    : { picture: false as const, bytes: limits.maxFileBytes };

export const megabytes = (bytes: number): number => Math.floor(bytes / (1024 * 1024));

/** The name of the converted file: the original's without its extension, `.jpg` instead. */
export const jpegName = (name: string): string => `${name.replace(/\.[^./\\]+$/, '') || 'photo'}.jpg`;

/**
 * The photo as a JPEG, or null when this browser cannot read the format (Safari reads HEIC, Chrome does not); the
 * caller says so, nothing else is sent in its place.
 */
export async function heicToJpeg(file: File): Promise<File | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY),
    );
    return blob
      ? new File([blob], jpegName(file.name), { type: 'image/jpeg', lastModified: file.lastModified })
      : null;
  } catch {
    return null;
  }
}
