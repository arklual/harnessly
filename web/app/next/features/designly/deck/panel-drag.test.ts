// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DOCK_W,
  dockWidthAt,
  fitFloat,
  readPanelGeom,
  useDeckChatPlacement,
  writePanelGeom,
} from '@/next/features/designly/deck/panel-drag';
import { DECK_PANEL } from '@/next/features/designly/deck/types';
import { FLOAT_MIN, type IFloat, type TDock, type TZone } from '@/next/features/designly/site-drag';
import type { ISiteStage } from '@/next/features/designly/site-view';
import type { TSiteMode } from '@/next/features/designly/site-chat';

const makeHostRef = (width = 1280, height = 800) => {
  const el = document.createElement('div');
  el.className = 'hx-deck';
  el.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      right: width,
      bottom: height,
      width,
      height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  return { current: el };
};

describe('deck & video chat placement', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('clamps docked width on left and right edges', () => {
    expect(dockWidthAt(340, 100, 'left')).toBe(440);
    expect(dockWidthAt(340, -100, 'right')).toBe(440);
    expect(dockWidthAt(340, 100, 'right')).toBe(DOCK_W.min);
    expect(dockWidthAt(340, -500, 'left')).toBe(DOCK_W.min);
    expect(dockWidthAt(340, 500, 'left')).toBe(DOCK_W.max);
  });

  it('fits floating geometry cleanly inside host dimensions', () => {
    const fitted = fitFloat(null, { width: 1200, height: 800 });
    expect(fitted.w).toBeGreaterThanOrEqual(FLOAT_MIN.w);
    expect(fitted.h).toBeGreaterThanOrEqual(FLOAT_MIN.h);
    expect(fitted.x).toBeGreaterThanOrEqual(8);
    expect(fitted.y).toBeGreaterThanOrEqual(12);

    const clamped = fitFloat({ x: 5000, y: 5000, w: 900, h: 900 }, { width: 900, height: 600 });
    expect(clamped.x + clamped.w).toBeLessThanOrEqual(900);
    expect(clamped.y + clamped.h).toBeLessThanOrEqual(600);
  });

  it('persists and restores panel geometry from localStorage', () => {
    writePanelGeom({ dockW: 420, float: { x: 120, y: 80, w: 400, h: 460 } });
    expect(readPanelGeom()).toEqual({ dockW: 420, float: { x: 120, y: 80, w: 400, h: 460 } });
  });

  it('supports left, right, float, island, and minimized pill in standalone mode', () => {
    const hostRef = makeHostRef();
    const { result } = renderHook(() =>
      useDeckChatPlacement({ hostRef, phone: false, embed: false, active: true }),
    );

    expect(result.current.panelMode).toBe(DECK_PANEL.dock);
    expect(result.current.dock).toBe('left');
    expect(hostRef.current.style.getPropertyValue('--site-chat')).toBe(`${DOCK_W.default}px`);

    act(() => result.current.placement.onZone('right', null));
    expect(result.current.panelMode).toBe(DECK_PANEL.dock);
    expect(result.current.dock).toBe('right');

    act(() => result.current.placement.onZone('float', { x: 200, y: 90, w: 380, h: 480 }));
    expect(result.current.panelMode).toBe(DECK_PANEL.float);
    expect(hostRef.current.style.getPropertyValue('--fx')).toBe('200px');
    expect(hostRef.current.style.getPropertyValue('--fy')).toBe('90px');
    expect(hostRef.current.style.getPropertyValue('--fw')).toBe('380px');
    expect(hostRef.current.style.getPropertyValue('--fh')).toBe('480px');

    act(() => result.current.placement.onZone('island', null));
    expect(result.current.panelMode).toBe(DECK_PANEL.island);
    expect(result.current.siteMode).toBe('island');
    expect(result.current.min).toBe(false);

    act(() => result.current.placement.onZone('min', null));
    expect(result.current.panelMode).toBe(DECK_PANEL.island);
    expect(result.current.min).toBe(true);

    act(() => result.current.openPanel());
    expect(result.current.panelMode).toBe(DECK_PANEL.dock);
    expect(result.current.dock).toBe('right');
  });

  it('delegates all 4 placement zones and sizing to ISiteStage when wired', () => {
    const hostRef = makeHostRef();
    const onZone = vi.fn<(zone: TZone, drop: IFloat | null) => void>();
    const onFloat = vi.fn<(f: IFloat) => void>();
    const onChatW = vi.fn<(w: number) => void>();
    const bindSection = vi.fn<(el: HTMLElement | null) => void>();

    const makeStage = (overrides: Partial<ISiteStage> = {}): ISiteStage =>
      ({
        mode: 'chat' as TSiteMode,
        min: false,
        dock: 'left' as TDock,
        chatW: 372,
        float: null,
        onZone,
        onFloat,
        onChatW,
        bindSection,
        ...overrides,
      }) as ISiteStage;

    const { result, rerender } = renderHook(
      ({ stage }) => useDeckChatPlacement({ hostRef, stage, phone: false, embed: false, active: true }),
      { initialProps: { stage: makeStage() } },
    );

    expect(bindSection).toHaveBeenCalledWith(hostRef.current);
    expect(result.current.panelMode).toBe(DECK_PANEL.dock);
    expect(result.current.dock).toBe('left');
    expect(result.current.placement.chatW).toBe(372);

    act(() => result.current.placement.onZone('right', null));
    expect(onZone).toHaveBeenCalledWith('right', null);

    act(() => result.current.placement.onZone('island', null));
    expect(onZone).toHaveBeenCalledWith('island', null);

    rerender({ stage: makeStage({ mode: 'island', min: true, dock: 'right' }) });
    expect(result.current.panelMode).toBe(DECK_PANEL.island);
    expect(result.current.dock).toBe('right');
    expect(result.current.min).toBe(true);

    act(() => result.current.placement.onChatW(450));
    expect(onChatW).toHaveBeenCalledWith(450);

    act(() => result.current.togglePanel());
    expect(onZone).toHaveBeenCalledWith('right', null);
  });
});
