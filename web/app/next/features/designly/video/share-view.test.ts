import { describe, expect, it } from 'vitest';
import { readVideoLinkView, startFormat, videoViewOf } from '@/next/features/designly/video/share-view';

describe('the view of a video link', () => {
  it('has the video mode, the video flag, the counting and the format', () => {
    expect(videoViewOf({ stats: true, format: '9:16' })).toEqual({
      v: 1,
      deck: 'video',
      video: true,
      stats: true,
      format: '9:16',
    });
  });

  it('reads back what it wrote, and nothing from a deck link', () => {
    expect(readVideoLinkView(videoViewOf({ stats: false, format: '16:9' }))).toEqual({
      stats: false,
      format: '16:9',
    });
    expect(readVideoLinkView({ v: 1, deck: 'slides', pdf: true, video: true, stats: true })).toBeNull();
    expect(readVideoLinkView(null)).toBeNull();
    expect(readVideoLinkView({ deck: 'video', format: '4:3' })).toEqual({ stats: false, format: null });
  });

  it('starts in the link format when it is published, else 16:9, else what there is', () => {
    const view = videoViewOf({ stats: true, format: '9:16' });
    expect(startFormat(view, ['16:9', '9:16'])).toBe('9:16');
    expect(startFormat(view, ['16:9'])).toBe('16:9');
    expect(startFormat(view, ['9:16'])).toBe('9:16');
    expect(startFormat(null, ['9:16', '16:9'])).toBe('16:9');
    expect(startFormat(view, [])).toBeNull();
  });
});
