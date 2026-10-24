import { describe, expect, it } from 'vitest';
import { isHeic, isPicture, jpegName, limitFor, megabytes } from '@/next/commands/photo';

describe('photo preparation', () => {
  it('knows a HEIC by its type or, where the type is empty, by its name', () => {
    expect(isHeic({ type: 'image/heic', name: 'IMG_1.HEIC' })).toBe(true);
    expect(isHeic({ type: 'image/heif' })).toBe(true);
    expect(isHeic({ type: '', name: 'IMG_1.heic' })).toBe(true);
    expect(isHeic({ type: 'image/jpeg', name: 'IMG_1.jpg' })).toBe(false);
  });

  it('names the converted file', () => {
    expect(jpegName('IMG_0001.HEIC')).toBe('IMG_0001.jpg');
    expect(jpegName('a.b.heif')).toBe('a.b.jpg');
    expect(jpegName('')).toBe('photo.jpg');
  });

  it('takes the machine limit by the kind the runtime gives the file', () => {
    const limits = { maxImageBytes: 10 << 20, maxFileBytes: 50 << 20 };
    expect(isPicture('image/jpeg')).toBe(true);
    expect(isPicture('image/heic')).toBe(false);
    expect(limitFor({ type: 'image/png' }, limits).bytes).toBe(10 << 20);
    expect(limitFor({ type: 'application/pdf' }, limits).bytes).toBe(50 << 20);
    expect(megabytes(10 << 20)).toBe(10);
  });
});
