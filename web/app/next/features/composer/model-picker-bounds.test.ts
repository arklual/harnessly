// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clampPopoverLeft, horizontalBounds, visibleBounds } from '@/next/features/composer/model-picker';

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const rect = (top: number, bottom: number, left = 0, right = 0) =>
  ({ top, bottom, left, right, width: right - left, height: bottom - top }) as DOMRect;

// HRN-1735: a screen body with its own overflow clips the popover at its top edge; the room is counted from there.
describe('visibleBounds', () => {
  it('is the window when nothing clips', () => {
    document.body.innerHTML = '<div><button id="a"></button></div>';
    const bounds = visibleBounds(document.getElementById('a'));
    expect(bounds).toEqual({ top: 0, bottom: window.innerHeight });
  });

  it('stops at an ancestor that clips', () => {
    document.body.innerHTML =
      '<div id="body" style="overflow-y:hidden"><div><button id="a"></button></div></div>';
    vi.spyOn(document.getElementById('body')!, 'getBoundingClientRect').mockReturnValue(rect(139, 400));
    const bounds = visibleBounds(document.getElementById('a'));
    expect(bounds).toEqual({ top: 139, bottom: 400 });
  });
});

// HRN-1908: on mobile (or a narrow split column) the 340px popover stays inside the visible horizontal bounds.
describe('horizontalBounds', () => {
  it('is the window when nothing clips horizontally', () => {
    document.body.innerHTML = '<div><button id="a"></button></div>';
    expect(horizontalBounds(document.getElementById('a'))).toEqual({ left: 0, right: window.innerWidth });
  });

  it('stops at an ancestor with overflow-x clipping', () => {
    document.body.innerHTML =
      '<div id="col" style="overflow-x:hidden"><div><button id="a"></button></div></div>';
    vi.spyOn(document.getElementById('col')!, 'getBoundingClientRect').mockReturnValue(rect(0, 800, 40, 400));
    expect(horizontalBounds(document.getElementById('a'))).toEqual({ left: 40, right: 400 });
  });
});

describe('clampPopoverLeft', () => {
  it('keeps the default -4px offset when there is room on desktop', () => {
    expect(clampPopoverLeft(320, 340, 0, 1440)).toBe(-4);
  });

  it('shifts left on a 390px mobile viewport so the right edge stays inside with 8px margin', () => {
    // anchor at x=70: desired 66 + 340 = 406 > 382 -> clamped to x=42 -> offset -28
    expect(clampPopoverLeft(70, 340, 0, 390)).toBe(-28);
  });

  it('clamps to the left edge on a very narrow screen', () => {
    // 320px viewport, pop width shrunk to 304 -> minLeft=8, maxLeft=8 -> offset 8 - 70 = -62
    expect(clampPopoverLeft(70, 304, 0, 320)).toBe(-62);
  });

  it('never pushes past the left bound when the anchor is at the left edge', () => {
    // anchor at x=6: desired 2 < minLeft=8 -> clamped to 8 -> offset +2
    expect(clampPopoverLeft(6, 340, 0, 1440)).toBe(2);
  });
});
