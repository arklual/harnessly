// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import usePaneMotion, { paneExitMs } from '@/next/features/shell/use-pane-motion';

interface IFake {
  target: HTMLElement;
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
  cancel: ReturnType<typeof vi.fn>;
  playState: string;
}

const fakes: IFake[] = [];

const setup = (media: Record<string, boolean> = {}) => {
  const column = document.createElement('main');
  column.className = 'hx-main';
  column.style.setProperty('--hx-block-gap', '10px');
  Object.defineProperty(column, 'clientWidth', { value: 1000 });
  const card = document.createElement('div');
  card.className = 'hx-chatcard';
  const body = document.createElement('div');
  body.className = 'hx-main__body';
  const headerEnd = document.createElement('div');
  headerEnd.className = 'hx-header__end';
  const side = document.createElement('div');
  side.className = 'hx-side';
  body.append(headerEnd, side);
  card.append(body);
  const pane = document.createElement('aside');
  pane.className = 'hx-pane';
  column.append(card, pane);
  document.body.append(column);
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({ matches: media[query] ?? false })),
  );
  // The pane is 400 wide, and so is the probe sized by --pane-w.
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get() {
      return this === pane || this.style?.getPropertyValue('width') === 'var(--pane-w)' ? 400 : 0;
    },
  });
  return { column, card, body, headerEnd, side, pane, ref: { current: pane } };
};

beforeEach(() => {
  fakes.length = 0;
  HTMLElement.prototype.animate = vi.fn(function (this: HTMLElement, keyframes: Keyframe[], options) {
    const fake: IFake = {
      target: this,
      keyframes,
      options: options as KeyframeAnimationOptions,
      cancel: vi.fn(),
      playState: 'running',
    };
    fakes.push(fake);
    return fake as unknown as Animation;
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('usePaneMotion', () => {
  it('moves nothing on the first render', () => {
    const { ref } = setup();
    renderHook(() => usePaneMotion(ref, true));
    expect(fakes).toHaveLength(0);
  });

  it('opening narrows the chat block, keeps its contents at the final width and brings the pane in beside it', () => {
    const { ref, card, body, headerEnd, side, pane } = setup();
    const { rerender } = renderHook(({ open }) => usePaneMotion(ref, open), {
      initialProps: { open: false },
    });
    rerender({ open: true });
    const of = (el: HTMLElement) => fakes.find((x) => x.target === el);
    // 1000 wide column, pane 400 and a 10px gap: the chat block goes from 1000 to 590.
    expect(of(card)?.keyframes).toEqual([
      { flex: '0 0 auto', width: '1000px' },
      { flex: '0 0 auto', width: '590px' },
    ]);
    expect(of(body)?.keyframes).toEqual([
      { width: '590px', translate: '205px 0' },
      { width: '590px', translate: '0px 0' },
    ]);
    expect(of(headerEnd)?.keyframes[0]).toEqual({ translate: '205px 0' });
    expect(of(side)?.keyframes[0]).toEqual({ translate: '205px 0' });
    // The pane's edge keeps the gap to the chat block's: it travels 410px.
    expect(of(pane)?.keyframes).toEqual([
      { transform: 'translateX(410px)' },
      { transform: 'translateX(0px)' },
    ]);
    expect(of(pane)?.options).toMatchObject({ duration: 460, easing: 'cubic-bezier(0.45, 0, 0.2, 1)' });
  });

  it('closing widens the chat block and sends the pane out', () => {
    const { ref, card, body, pane } = setup();
    const { rerender } = renderHook(({ open }) => usePaneMotion(ref, open), { initialProps: { open: true } });
    rerender({ open: false });
    const of = (el: HTMLElement) => fakes.find((x) => x.target === el);
    expect(of(card)?.keyframes).toEqual([
      { flex: '0 0 auto', width: '590px' },
      { flex: '0 0 auto', width: '1000px' },
    ]);
    expect(of(body)?.keyframes[0]).toEqual({ width: '1000px', translate: '-205px 0' });
    expect(of(pane)?.keyframes).toEqual([
      { transform: 'translateX(0px)' },
      { transform: 'translateX(410px)' },
    ]);
    expect(of(pane)?.options.fill).toBe('forwards');
  });

  it('a toggle in the middle cancels the slide that runs', () => {
    const { ref } = setup();
    const { rerender } = renderHook(({ open }) => usePaneMotion(ref, open), {
      initialProps: { open: false },
    });
    rerender({ open: true });
    const first = [...fakes];
    rerender({ open: false });
    for (const slide of first) expect(slide.cancel).toHaveBeenCalled();
  });

  it('skips the slide on the phone and with reduced motion', () => {
    const phone = setup({ '(max-width: 900px)': true });
    const a = renderHook(({ open }) => usePaneMotion(phone.ref, open), { initialProps: { open: false } });
    a.rerender({ open: true });
    expect(fakes).toHaveLength(0);
    a.unmount();
    document.body.replaceChildren();
    const calm = setup({ '(prefers-reduced-motion: reduce)': true });
    const b = renderHook(({ open }) => usePaneMotion(calm.ref, open), { initialProps: { open: false } });
    b.rerender({ open: true });
    expect(fakes).toHaveLength(0);
  });

  it('keeps the closing pane as long as its way out takes', () => {
    setup();
    expect(paneExitMs()).toBe(460);
    setup({ '(max-width: 900px)': true });
    expect(paneExitMs()).toBe(300);
    setup({ '(prefers-reduced-motion: reduce)': true });
    expect(paneExitMs()).toBe(0);
  });
});
