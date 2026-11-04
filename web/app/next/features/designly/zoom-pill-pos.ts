// Where the canvas's zoom pill stands (HRN-673): by default in the bottom right corner of the canvas; the person may drag
// it anywhere over the canvas or hide it. Its place is kept per browser as its distance from the right and the bottom
// edges, so a window grown or narrowed keeps it by the same corner, and it is always put back inside the canvas.

export interface IPillPos {
  /** From the canvas's right edge to the pill's right edge, px. */
  right: number;
  /** From the canvas's bottom edge to the pill's bottom edge, px. */
  bottom: number;
}

export interface IPillPrefs {
  /** null: the corner it stands in by default. */
  pos: IPillPos | null;
  hidden: boolean;
}

export const PILL_DEFAULT: IPillPrefs = { pos: null, hidden: false };
/** The pill keeps this far from the canvas's edges. */
export const PILL_EDGE = 8;
/** A press that moved less than this is a click on the pill's buttons, not a drag. */
export const PILL_DRAG_SLOP = 4;

const KEY = 'hx-next-zoom-pill';

/** `pos` kept inside a canvas of `area`, for a pill of `pill`. */
export const clampPill = (
  pos: IPillPos,
  area: { w: number; h: number },
  pill: { w: number; h: number },
): IPillPos => ({
  right: Math.round(
    Math.min(Math.max(PILL_EDGE, pos.right), Math.max(PILL_EDGE, area.w - pill.w - PILL_EDGE)),
  ),
  bottom: Math.round(
    Math.min(Math.max(PILL_EDGE, pos.bottom), Math.max(PILL_EDGE, area.h - pill.h - PILL_EDGE)),
  ),
});

const isNum = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

export const parsePill = (raw: unknown): IPillPrefs => {
  if (typeof raw !== 'object' || raw === null) return PILL_DEFAULT;
  const rec = raw as Record<string, unknown>;
  const pos = rec.pos as Record<string, unknown> | null | undefined;
  return {
    pos: pos && isNum(pos.right) && isNum(pos.bottom) ? { right: pos.right, bottom: pos.bottom } : null,
    hidden: rec.hidden === true,
  };
};

export const readPill = (): IPillPrefs => {
  try {
    const text = localStorage.getItem(KEY);
    return text === null ? PILL_DEFAULT : parsePill(JSON.parse(text));
  } catch {
    return PILL_DEFAULT;
  }
};

export const writePill = (prefs: IPillPrefs): void => {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // Private mode or full storage: the pill keeps its place for this page.
  }
};
