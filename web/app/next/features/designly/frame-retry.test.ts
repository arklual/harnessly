import { describe, expect, it } from 'vitest';
import { frameRetryDelay, isFrameRefusal } from '@/next/features/designly/frame-retry';

describe('frame retry', () => {
  it('waits longer after each refusal, up to half a minute', () => {
    expect(frameRetryDelay(0)).toBe(2000);
    expect(frameRetryDelay(1)).toBe(4000);
    expect(frameRetryDelay(3)).toBe(16000);
    expect(frameRetryDelay(10)).toBe(30000);
  });

  it('reads only a refusal of the frame', () => {
    expect(isFrameRefusal({ hlViewError: { kind: 'refused', status: 502 } })).toBe(true);
    expect(isFrameRefusal({ hlViewError: { kind: 'script' } })).toBe(false);
    expect(isFrameRefusal({ type: 'tk:pick' })).toBe(false);
    expect(isFrameRefusal(null)).toBe(false);
    expect(isFrameRefusal('refused')).toBe(false);
  });
});
