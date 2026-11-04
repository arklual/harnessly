// The canvas's zoom pill in its corner (HRN-673): −, the scale, +, the fits and the lock, dragged by any part of it to
// any place over the canvas, and with its settings on a right click (a two-finger press on a trackpad): the scales, the
// fits, the lock, back to the corner, hide. A hidden pill comes back from the bar's «…».
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { ZoomControls, type IZoomControls } from '@/next/features/designly/site-dock';
import { FIT } from '@/next/features/designly/site-zoom';
import {
  clampPill,
  PILL_DEFAULT,
  PILL_DRAG_SLOP,
  readPill,
  writePill,
  type IPillPrefs,
} from '@/next/features/designly/zoom-pill-pos';
import Icon from '@/next/ui/icon';
import { usePresence } from '@/next/ui/presence';
import { t } from '@/next/i18n';

const MENU_MS = 190;
const SCALES = [50, 100, 200] as const;
const FITS = [
  { mode: FIT.width, label: 'next.site.fitWidth' },
  { mode: FIT.height, label: 'next.site.fitHeight' },
  { mode: FIT.whole, label: 'next.site.fitWhole' },
] as const;

const listeners = new Set<() => void>();
let prefs: IPillPrefs | null = null;
const snapshot = (): IPillPrefs => (prefs ??= readPill());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const setPrefs = (next: IPillPrefs) => {
  prefs = next;
  writePill(next);
  for (const listener of [...listeners]) listener();
};

/** The pill's place and whether it is hidden, shared by every canvas of the page. */
export const usePillPrefs = (): IPillPrefs => useSyncExternalStore(subscribe, snapshot, () => PILL_DEFAULT);
export const showPill = () => setPrefs({ ...snapshot(), hidden: false });

const sizeOf = (el: Element | null) => ({ w: el?.clientWidth ?? 0, h: el?.clientHeight ?? 0 });

export const ZoomPill = ({ zoom }: { zoom: IZoomControls }) => {
  const { pos, hidden } = usePillPrefs();
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const menu = usePresence(open ? true : null, MENU_MS);
  const dragged = useRef(false);

  // Its place, kept inside the canvas as the canvas changes its size.
  useLayoutEffect(() => {
    const el = ref.current;
    const area = el?.parentElement;
    if (!el || !area) return;
    const place = () => {
      if (!pos) {
        el.style.removeProperty('--pill-r');
        el.style.removeProperty('--pill-b');
        return;
      }
      const at = clampPill(pos, sizeOf(area), { w: el.offsetWidth, h: el.offsetHeight });
      el.style.setProperty('--pill-r', `${at.right}px`);
      el.style.setProperty('--pill-b', `${at.bottom}px`);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(area);
    return () => observer.disconnect();
  }, [pos, hidden]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // A press anywhere on the pill drags it once it moves; a press that does not move is the button's click.
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    const area = el?.parentElement;
    if (event.button !== 0 || !el || !area || open) return;
    event.stopPropagation();
    dragged.current = false;
    const start = { x: event.clientX, y: event.clientY };
    const box = area.getBoundingClientRect();
    const pill = el.getBoundingClientRect();
    const from = { right: box.right - pill.right, bottom: box.bottom - pill.bottom };
    const pillSize = { w: pill.width, h: pill.height };
    let at = from;
    const onMove = (move: PointerEvent) => {
      const dx = move.clientX - start.x;
      const dy = move.clientY - start.y;
      if (!dragged.current && Math.hypot(dx, dy) < PILL_DRAG_SLOP) return;
      if (!dragged.current) {
        dragged.current = true;
        el.dataset.dragging = 'true';
      }
      at = clampPill({ right: from.right - dx, bottom: from.bottom - dy }, sizeOf(area), pillSize);
      el.style.setProperty('--pill-r', `${at.right}px`);
      el.style.setProperty('--pill-b', `${at.bottom}px`);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (!dragged.current) return;
      delete el.dataset.dragging;
      setPrefs({ ...snapshot(), pos: at });
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  if (hidden) return null;
  const pick = (action: () => void) => {
    setOpen(false);
    action();
  };
  return (
    <div
      ref={ref}
      className="hx-vpzoom"
      data-placed={pos !== null}
      onPointerDown={onPointerDown}
      // The drag's release is no press on the button under it.
      onClickCapture={(event) => {
        if (!dragged.current) return;
        dragged.current = false;
        event.stopPropagation();
        event.preventDefault();
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        setOpen(true);
      }}
    >
      <ZoomControls zoom={zoom} />
      {menu.value !== null && (
        <div
          className="hx-site-menu hx-zoompill__menu"
          data-state={menu.state}
          role="menu"
          aria-label={t('next.site.zoomPill')}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <div className="hx-dl-pop__label">{t('next.site.zoom')}</div>
          <div className="hx-zoompill__scales">
            {SCALES.map((pct) => (
              <button
                key={pct}
                type="button"
                role="menuitemradio"
                className="hx-zoompill__scale"
                aria-checked={zoom.pct === pct}
                aria-disabled={zoom.locked}
                onClick={() => !zoom.locked && pick(() => zoom.zoomTo(pct))}
              >
                {pct}%
              </button>
            ))}
          </div>
          {FITS.map((item) => (
            <button
              key={item.mode}
              type="button"
              role="menuitemradio"
              className="hx-option"
              aria-checked={zoom.fitMode === item.mode}
              onClick={() => pick(() => zoom.fitTo(item.mode))}
            >
              <span className="hx-option__name">{t(item.label)}</span>
              {zoom.fitMode === item.mode && <Icon name="check" size="sm" className="hx-zoompill__check" />}
            </button>
          ))}
          <button
            type="button"
            role="menuitemcheckbox"
            className="hx-option"
            aria-checked={zoom.locked}
            onClick={() => pick(zoom.onLock)}
          >
            <Icon name={zoom.locked ? 'lock' : 'lock-open'} size="sm" />
            <span className="hx-option__name">
              {zoom.locked ? t('next.site.unlockView') : t('next.site.lockView')}
            </span>
          </button>
          <div className="hx-zoomctl__sep" role="separator" />
          {pos !== null && (
            <button
              type="button"
              role="menuitem"
              className="hx-option"
              onClick={() => pick(() => setPrefs({ ...snapshot(), pos: null }))}
            >
              <Icon name="corner-down-right" size="sm" />
              <span className="hx-option__name">{t('next.site.zoomPillCorner')}</span>
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            className="hx-option"
            onClick={() => pick(() => setPrefs({ ...snapshot(), hidden: true }))}
          >
            <Icon name="eye-off" size="sm" />
            <span className="hx-option__name">{t('next.site.zoomPillHide')}</span>
          </button>
          <div className="hx-zoompill__hint">{t('next.site.zoomPillHint')}</div>
        </div>
      )}
    </div>
  );
};
