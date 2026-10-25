// The foot of a design opened in the right pane (the Legacy pane's pager): a pill over the page with the way through the
// design's pages — back, «Главная 1/2» with the list of them, forward — and the switch of the page's live settings
// beside it (the «Состояния» panel). It is only a control: the pages and the panel are the view's.
import { useEffect, useRef, useState } from 'react';
import type { ISitePage } from '@/next/features/designly/site-view';
import Icon from '@/next/ui/icon';
import { usePresence } from '@/next/ui/presence';
import { t } from '@/next/i18n';

const MENU_MS = 200;

interface IPaneDockProps {
  pages: readonly ISitePage[];
  /** The page on screen; null while there is none. */
  path: string | null;
  onGo: (path: string) => void;
  /** The panel of the page's live settings: its switch. */
  tweaks: { on: boolean; disabled: boolean; onToggle: () => void };
}

export const PaneDock = ({ pages, path, onGo, tweaks }: IPaneDockProps) => {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const menu = usePresence(open ? true : null, MENU_MS);
  const at = pages.findIndex((p) => p.path === path);
  const page = at >= 0 ? pages[at] : null;
  const prev = at > 0 ? pages[at - 1] : null;
  const next = at >= 0 && at < pages.length - 1 ? pages[at + 1] : null;

  // A press elsewhere or Esc folds the list.
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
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

  return (
    <div className="hx-pdock" ref={root}>
      {menu.value !== null && (
        <div className="hx-site-menu hx-pdock__menu" data-state={menu.state} role="menu">
          <div className="hx-dl-pop__label">{t('next.site.pages')}</div>
          {pages.map((p) => (
            <button
              key={p.path}
              type="button"
              role="menuitem"
              className="hx-option"
              aria-selected={p.path === path}
              onClick={() => {
                setOpen(false);
                onGo(p.path);
              }}
            >
              <span className="hx-option__text">
                <span className="hx-option__name">{p.name}</span>
                <span className="hx-option__desc">{p.path}</span>
              </span>
              <Icon name="check" size="sm" className="hx-option__check" />
            </button>
          ))}
        </div>
      )}
      <div className="hx-pdock__pill">
        {pages.length > 1 && (
          <>
            <button
              type="button"
              className="hx-head-btn"
              aria-label={t('next.pane.designPrevPage')}
              aria-disabled={prev === null}
              onClick={() => prev && onGo(prev.path)}
            >
              <Icon name="chevron-left" size="sm" />
            </button>
            <button
              type="button"
              className="hx-pdock__pages"
              aria-expanded={open}
              aria-label={t('next.site.pages')}
              onClick={() => setOpen((on) => !on)}
            >
              <span className="hx-pdock__name">{page?.name ?? t('next.site.pages')}</span>
              {page && (
                <span className="hx-pdock__n">
                  {at + 1}/{pages.length}
                </span>
              )}
              <Icon name="chevron-down" size="sm" />
            </button>
            <button
              type="button"
              className="hx-head-btn"
              aria-label={t('next.pane.designNextPage')}
              aria-disabled={next === null}
              onClick={() => next && onGo(next.path)}
            >
              <Icon name="chevron-right" size="sm" />
            </button>
            <span className="hx-pdock__sep" />
          </>
        )}
        <button
          type="button"
          className="hx-head-btn hx-tipped"
          aria-pressed={tweaks.on}
          aria-disabled={tweaks.disabled}
          aria-label={t('next.pane.designStates')}
          onClick={tweaks.onToggle}
        >
          <Icon name="sliders-horizontal" size="sm" />
          <span className="hx-tip">
            {tweaks.disabled ? t('next.site.tweaksNone') : t('next.pane.designStates')}
          </span>
        </button>
      </div>
    </div>
  );
};
