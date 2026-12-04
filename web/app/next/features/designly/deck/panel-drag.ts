// Unified 4-mode chat placement for Sinopia's DeckView and VideoView, sharing the exact same drag/dock/float/island
// engine as SiteView (site-drag.ts + SiteIsland + .hx-site__ghost): dock left or right with resizable split border,
// floating window draggable by header and resizable from corner, and bottom island foldable into a mini pill.
import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { DECK_PANEL, type TDeckPanelMode } from '@/next/features/designly/deck/types';
import { firstFloat, type TSiteMode } from '@/next/features/designly/site-chat';
import {
  CHAT_W,
  FLOAT_MIN,
  type IFloat,
  type TDock,
  type TDropZone,
} from '@/next/features/designly/site-drag';
import type { ISiteStage } from '@/next/features/designly/site-view';

const STORE_KEY = 'hx-deck-panel-geom';
export const DOCK_W = { default: 340, min: 260, max: CHAT_W.max } as const;
const FLOAT_DEFAULT_W = 360;

export interface IPanelGeom {
  dockW: number;
  float: IFloat | null;
}

const clamp = (low: number, high: number, v: number) => Math.max(low, Math.min(high, v));
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export const readPanelGeom = (): IPanelGeom => {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return { dockW: DOCK_W.default, float: null };
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return { dockW: DOCK_W.default, float: null };
    const rec = parsed as Record<string, unknown>;
    const dockW = isNum(rec.dockW) ? clamp(DOCK_W.min, DOCK_W.max, Math.round(rec.dockW)) : DOCK_W.default;
    const f = rec.float;
    let float: IFloat | null = null;
    if (
      typeof f === 'object' &&
      f !== null &&
      isNum((f as Record<string, unknown>).x) &&
      isNum((f as Record<string, unknown>).y) &&
      isNum((f as Record<string, unknown>).w) &&
      isNum((f as Record<string, unknown>).h)
    ) {
      const fr = f as Record<string, number>;
      float = {
        x: Math.round(fr.x),
        y: Math.round(fr.y),
        w: Math.max(FLOAT_MIN.w, Math.round(fr.w)),
        h: Math.max(FLOAT_MIN.h, Math.round(fr.h)),
      };
    }
    return { dockW, float };
  } catch {
    return { dockW: DOCK_W.default, float: null };
  }
};

export const writePanelGeom = (geom: IPanelGeom): void => {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(geom));
  } catch {
    // Storage may be unavailable (private mode, sandbox); keep working in memory.
  }
};

/** Clamps a floating panel rectangle inside its `.hx-deck` host. */
export const fitFloat = (current: IFloat | null, host: { width: number; height: number }): IFloat => {
  const maxW = Math.max(FLOAT_MIN.w, host.width - 24);
  const maxH = Math.max(FLOAT_MIN.h, host.height - 76);
  const w = clamp(FLOAT_MIN.w, maxW, current?.w ?? FLOAT_DEFAULT_W);
  const h = clamp(FLOAT_MIN.h, maxH, current?.h ?? Math.min(560, maxH));
  const x = clamp(8, Math.max(8, host.width - w - 8), current?.x ?? 24);
  const y = clamp(12, Math.max(12, host.height - h - 12), current?.y ?? 64);
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
};

/** Resizes docked width by horizontal delta `dx`, clamped within desktop panel bounds. */
export const dockWidthAt = (startW: number, dx: number, dock: TDock = 'left'): number =>
  Math.round(clamp(DOCK_W.min, DOCK_W.max, startW + (dock === 'right' ? -dx : dx)));

export interface IPanelPlacement {
  dock: TDock;
  float: IFloat | null;
  chatW: number;
  onZone: TDropZone;
  onFloat: (next: IFloat) => void;
  onChatW: (width: number) => void;
}

export interface IDeckChatPlacement {
  /** Active panel mode on screen (respecting `active` and `embed`). */
  panelMode: TDeckPanelMode;
  /** Whether the chat panel (dock or float) or bottom island is currently shown. */
  panelOn: boolean;
  /** Docked side ('left' | 'right'). */
  dock: TDock;
  /** SiteChat-compatible mode attribute for shared island/ghost CSS rules. */
  siteMode: TSiteMode;
  /** Whether the bottom island is folded into its mini pill. */
  min: boolean;
  /** Placement callbacks passed into DeckPanel / VideoPanel. */
  placement: IPanelPlacement;
  /** Sets the panel mode explicitly (dock / float / island / off). */
  setMode: (next: TDeckPanelMode) => void;
  /** Top bar toggle button: opens full panel from off/island, or hides it. */
  togglePanel: () => void;
  /** Ensures a full tabbed panel (dock or float) is visible when jumping to Notes/Comments/Chat. */
  openPanel: () => void;
}

/**
 * Coordinates chat placement for DeckView and VideoView. When `stage.onZone` is provided (real workspace), state is
 * backed directly by `useSiteStage` (so SiteIsland, drag ghosts, and persisted per-design layout stay 100% in sync);
 * otherwise falls back to local state for standalone tests/galleries.
 */
export const useDeckChatPlacement = ({
  hostRef,
  stage,
  phone,
  embed,
  active,
}: {
  hostRef: RefObject<HTMLDivElement | null>;
  stage?: ISiteStage;
  phone: boolean;
  embed: boolean;
  active: boolean;
}): IDeckChatPlacement => {
  const wired = stage?.onZone !== undefined;
  const [hidden, setHidden] = useState(phone);
  const [localMode, setLocalMode] = useState<TDeckPanelMode>(phone ? DECK_PANEL.off : DECK_PANEL.dock);
  const [localDock, setLocalDock] = useState<TDock>('left');
  const [localGeom, setLocalGeom] = useState<IPanelGeom>(readPanelGeom);
  const [localMin, setLocalMin] = useState(false);

  // A phone hides the panel sheet by default; widening back to desktop restores the chat.
  const [wasPhone, setWasPhone] = useState(phone);
  if (wasPhone !== phone) {
    setWasPhone(phone);
    setHidden(phone);
    if (!wired) setLocalMode(phone ? DECK_PANEL.off : DECK_PANEL.dock);
  }

  const stageRef = useRef(stage);
  useLayoutEffect(() => {
    stageRef.current = stage;
  });

  // Bind the host element to useSiteStage so firstFloat/callOver measure .hx-deck accurately.
  useLayoutEffect(() => {
    const el = hostRef.current;
    stageRef.current?.bindSection?.(el);
    return () => stageRef.current?.bindSection?.(null);
  }, [hostRef]);

  const dock: TDock = phone ? 'left' : wired ? (stage?.dock ?? 'left') : localDock;
  const chatW = clamp(
    DOCK_W.min,
    DOCK_W.max,
    Math.round((wired ? stage?.chatW : localGeom.dockW) || DOCK_W.default),
  );
  const rawFloat = wired ? (stage?.float ?? null) : localGeom.float;

  const panelMode: TDeckPanelMode = (() => {
    if (!active || embed) return DECK_PANEL.off;
    if (!wired) return localMode;
    if (hidden) return DECK_PANEL.off;
    if (phone) return DECK_PANEL.dock;
    if (stage?.mode === 'island') return DECK_PANEL.island;
    if (stage?.mode === 'float') return DECK_PANEL.float;
    return DECK_PANEL.dock;
  })();

  const min = panelMode === DECK_PANEL.island && (wired ? stage?.min === true : localMin);
  const siteMode: TSiteMode =
    panelMode === DECK_PANEL.island ? 'island' : panelMode === DECK_PANEL.float ? 'float' : 'chat';

  const hostBox = useCallback(() => {
    const r = hostRef.current?.getBoundingClientRect();
    return {
      width: r && r.width > 0 ? r.width : window.innerWidth,
      height: r && r.height > 0 ? r.height : window.innerHeight,
    };
  }, [hostRef]);

  const onFloat = useCallback(
    (next: IFloat) => {
      if (wired) {
        stageRef.current?.onFloat?.(next);
        return;
      }
      setLocalGeom((cur) => {
        const updated = { ...cur, float: next };
        writePanelGeom(updated);
        return updated;
      });
    },
    [wired],
  );

  const onChatW = useCallback(
    (width: number) => {
      const clamped = clamp(DOCK_W.min, DOCK_W.max, Math.round(width));
      if (wired) {
        stageRef.current?.onChatW?.(clamped);
        return;
      }
      setLocalGeom((cur) => {
        const updated = { ...cur, dockW: clamped };
        writePanelGeom(updated);
        return updated;
      });
    },
    [wired],
  );

  const onZone: TDropZone = useCallback(
    (zone, drop) => {
      if (wired) {
        stageRef.current?.onZone?.(zone, drop);
        if (zone !== 'min') setHidden(false);
        return;
      }
      if (zone === 'min') {
        setLocalMin(true);
        return;
      }
      setLocalMin(false);
      if (zone === 'left' || zone === 'right') {
        setLocalDock(zone);
        setLocalMode(DECK_PANEL.dock);
      } else if (zone === 'float') {
        if (drop) onFloat(drop);
        setLocalMode(DECK_PANEL.float);
      } else if (zone === 'island') {
        setLocalMode(DECK_PANEL.island);
      }
    },
    [wired, onFloat],
  );

  const setMode = useCallback(
    (next: TDeckPanelMode) => {
      if (!wired) {
        if (next === DECK_PANEL.float && !localGeom.float) {
          onFloat(firstFloat(hostBox()));
        }
        setLocalMode(next);
        return;
      }
      if (next === DECK_PANEL.off) {
        setHidden(true);
        return;
      }
      setHidden(false);
      if (next === DECK_PANEL.island) {
        stageRef.current?.onZone?.('island', null);
      } else if (next === DECK_PANEL.float) {
        const current = stageRef.current?.float ?? firstFloat(hostBox());
        stageRef.current?.onZone?.('float', current);
      } else {
        stageRef.current?.onZone?.(dock, null);
      }
    },
    [wired, dock, hostBox, localGeom.float, onFloat],
  );

  const togglePanel = useCallback(() => {
    if (panelMode === DECK_PANEL.off || panelMode === DECK_PANEL.island) {
      setMode(DECK_PANEL.dock);
    } else {
      setMode(DECK_PANEL.off);
    }
  }, [panelMode, setMode]);

  const openPanel = useCallback(() => {
    if (panelMode === DECK_PANEL.off || panelMode === DECK_PANEL.island) {
      setMode(DECK_PANEL.dock);
    }
  }, [panelMode, setMode]);

  // Keep --site-chat and --fx/--fy/--fw/--fh synced on .hx-deck for CSS and site-drag.ts.
  // CSS derives --pw from --site-chat so dragSplit resizes both panel and stage smoothly in lockstep.
  const floatRef = useRef(rawFloat);
  useLayoutEffect(() => {
    floatRef.current = rawFloat;
  });

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    host.style.setProperty('--site-chat', `${chatW}px`);
    if (phone || panelMode !== DECK_PANEL.float) {
      host.style.removeProperty('--fx');
      host.style.removeProperty('--fy');
      host.style.removeProperty('--fw');
      host.style.removeProperty('--fh');
      return;
    }
    const applyFloat = () => {
      const box = host.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return;
      const f = fitFloat(floatRef.current, box);
      host.style.setProperty('--fx', `${f.x}px`);
      host.style.setProperty('--fy', `${f.y}px`);
      host.style.setProperty('--fw', `${f.w}px`);
      host.style.setProperty('--fh', `${f.h}px`);
    };
    applyFloat();
    if (typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(applyFloat);
    obs.observe(host);
    return () => obs.disconnect();
  }, [hostRef, chatW, panelMode, phone, rawFloat]);

  const activeFloat =
    panelMode === DECK_PANEL.float
      ? (rawFloat ??
        fitFloat(null, {
          width: typeof window !== 'undefined' ? window.innerWidth : 1280,
          height: typeof window !== 'undefined' ? window.innerHeight : 800,
        }))
      : rawFloat;

  return {
    panelMode,
    panelOn: panelMode !== DECK_PANEL.off,
    dock,
    siteMode,
    min,
    placement: {
      dock,
      float: activeFloat,
      chatW,
      onZone,
      onFloat,
      onChatW,
    },
    setMode,
    togglePanel,
    openPanel,
  };
};
