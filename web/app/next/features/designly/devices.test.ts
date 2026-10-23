import { describe, expect, it } from 'vitest';
import { deviceOf, viewportOf, VP_KIND } from '@/next/features/designly/devices';

const AREA = { w: 1172, h: 776 };

describe('viewportOf', () => {
  it('«Резина» is the area itself', () => {
    expect(viewportOf(deviceOf('fill'), AREA, null, false)).toMatchObject({
      kind: VP_KIND.fill,
      vw: 1172,
      vh: 776,
      fit: 1,
    });
  });

  it('an own size of «Резина» is drawn at that size and scaled to fit', () => {
    const vp = viewportOf(deviceOf('fill'), AREA, { w: 1920, h: 1080 }, false);
    expect(vp).toMatchObject({ kind: VP_KIND.size, vw: 1920, vh: 1080 });
    expect(vp.fit).toBeCloseTo((1172 - 48) / 1920, 4);
  });

  it('a phone in its case scales the page into the case screen', () => {
    const vp = viewportOf(deviceOf('ip15'), AREA, null, false);
    expect(vp.kind).toBe(VP_KIND.frame);
    expect(vp.k).toBeCloseTo(390 / 393, 4);
    expect(vp.cvh).toBe(Math.round(830 / (390 / 393)));
    expect(vp.fit).toBeCloseTo((776 - 48) / 868, 4);
  });

  it('a turned device swaps the viewport and the case', () => {
    const vp = viewportOf(deviceOf('ipad'), AREA, null, true);
    expect(vp).toMatchObject({ rot: true, vw: 1194, vh: 834, bw: 778, bh: 560 });
  });

  it('an unknown device is «Резина»', () => {
    expect(deviceOf('nope').id).toBe('fill');
  });
});
