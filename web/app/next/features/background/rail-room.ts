// Whether the right column has room beside the chat. It stands at the top right of the stage and must not come near the
// column of the chat (its widest width, centred in what the pane leaves of the stage): the room is counted from the
// widths, not read off the screen, so it does not flicker while the pane or the sidebar slides.
import { useEffect, useState } from 'react';

/** The air kept between the chat's column and the right column. */
export const RAIL_GAP = 24;
/** Where the column stands from the stage's edge: at rest, and beside the pane (styles/background.css, pane.css). */
const EDGE = 16;
const EDGE_BESIDE_PANE = 28;
/** The room the pane keeps from the feed: its width and the gap to the feed (styles/pane.css). */
const PANE_GAP = 12;
const PHONE_QUERY = '(max-width: 900px)';

export interface IRailGeometry {
  /** The stage's width, and the pane's (0 with no pane). */
  stage: number;
  pane: number;
  /** The chat column's widest width and the side padding of the feed. */
  feedMax: number;
  feedPad: number;
  /** The right column's own width. */
  rail: number;
}

/** True when the column stands clear of the chat's column by RAIL_GAP. */
export const railFits = ({ stage, pane, feedMax, feedPad, rail }: IRailGeometry): boolean => {
  const area = stage - (pane > 0 ? pane + PANE_GAP : 0);
  const column = Math.min(feedMax, Math.max(0, area - 2 * feedPad));
  const columnRight = area - (area - column) / 2;
  const railLeft = stage - (pane > 0 ? pane + EDGE_BESIDE_PANE : EDGE) - rail;
  return columnRight + RAIL_GAP <= railLeft;
};

const px = (value: string, fallback: number): number => {
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : fallback;
};

const measure = (rail: HTMLElement, stage: HTMLElement): boolean => {
  const feed = stage.querySelector<HTMLElement>('.hx-feed');
  const inner = stage.querySelector<HTMLElement>('.hx-feed__inner');
  const pane = stage.querySelector<HTMLElement>('.hx-pane:not([data-state="closing"])');
  const feedPad = feed ? px(getComputedStyle(feed).paddingLeft, 32) : 32;
  return railFits({
    stage: stage.clientWidth,
    pane: pane ? pane.offsetWidth : 0,
    feedMax: inner ? px(getComputedStyle(inner).maxWidth, 760) : 760,
    feedPad,
    rail: rail.offsetWidth,
  });
};

/**
 * What the screen allows the column on its own: it fits beside the chat, the left sidebar is folded, and the window is
 * not a phone. The sidebar open always takes the column away, however wide the window is.
 */
export const useRailRoom = (rail: HTMLElement | null): boolean => {
  const [room, setRoom] = useState(false);

  useEffect(() => {
    const stage = rail?.offsetParent instanceof HTMLElement ? rail.offsetParent : null;
    if (!rail || !stage) return;
    const app = stage.closest<HTMLElement>('.hx-app');
    const phone = window.matchMedia(PHONE_QUERY);
    const update = () => {
      const folded = app?.dataset.side !== 'open';
      setRoom(folded && !phone.matches && measure(rail, stage));
    };
    update();
    const resize = new ResizeObserver(update);
    resize.observe(stage);
    // The pane comes and goes inside the stage, and the sidebar's state is an attribute of the frame above it.
    const mutate = new MutationObserver(update);
    mutate.observe(stage, { attributes: true, attributeFilter: ['style', 'data-pane'], childList: true });
    if (app) mutate.observe(app, { attributes: true, attributeFilter: ['data-side'] });
    phone.addEventListener('change', update);
    return () => {
      resize.disconnect();
      mutate.disconnect();
      phone.removeEventListener('change', update);
    };
  }, [rail]);

  return rail !== null && room;
};
