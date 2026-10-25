// The canvas of a design (TCK-3156): the viewport's box is zoomed and panned freely over its area, like a canvas in a
// design tool. The view is a scale and a shift of the box from where the layout put it (transform-origin at its corner);
// zooming keeps the point under the cursor in place. Pure: the hook in use-canvas-zoom.ts applies it.
import type { IPoint } from '@/next/features/designly/site-drag';

export interface IZoom {
  /** The scale over the fit the layout chose. */
  s: number;
  /** The shift of the box, in the area's pixels. */
  x: number;
  y: number;
}

export const ZOOM = { min: 0.25, max: 4, step: 1.25 } as const;
export const ZOOM_FIT: IZoom = { s: 1, x: 0, y: 0 };

const clamp = (low: number, high: number, value: number) => Math.max(low, Math.min(high, value));

/** The view at another scale with `at` (relative to the box's own corner as the layout put it) staying in place. */
export const zoomAt = (z: IZoom, at: IPoint, scale: number): IZoom => {
  const s = clamp(ZOOM.min, ZOOM.max, scale);
  const k = s / z.s;
  return { s, x: at.x - (at.x - z.x) * k, y: at.y - (at.y - z.y) * k };
};

/** The view shifted by the pointer's move. */
export const panBy = (z: IZoom, dx: number, dy: number): IZoom => ({ s: z.s, x: z.x + dx, y: z.y + dy });

/** A wheel's turn as a factor of scale: a trackpad's pinch gives small steps and follows the fingers, a mouse's notch
 *  is capped to one even step (about a fifth). */
export const wheelFactor = (deltaY: number): number => Math.exp(clamp(-0.2, 0.2, -deltaY * 0.01));

export const isFit = (z: IZoom): boolean => z.s === 1 && z.x === 0 && z.y === 0;

/** The scale the person reads: the layout's fit times the view's, in percent. */
export const zoomPct = (fit: number, z: IZoom): number => Math.round(fit * z.s * 100);

/**
 * A point of the section with the view at the fit, carried to where it is with the view: `origin` is the box's
 * corner in the section as the layout put it. Its inverse brings a point picked on the zoomed page back to the fit.
 */
export const shiftOf = (z: IZoom, origin: IPoint): IPoint => ({
  x: origin.x * (1 - z.s) + z.x,
  y: origin.y * (1 - z.s) + z.y,
});

export const unzoomed = (z: IZoom, shift: IPoint, at: IPoint): IPoint => ({
  x: (at.x - shift.x) / z.s,
  y: (at.y - shift.y) / z.s,
});

/** How much of the box stays in the area however far it is panned: it can never be lost off the canvas. */
export const KEEP_PX = 80;

/**
 * The view with the box kept in the area: `box` is the box's corner (in the area's pixels, as the layout put it) and
 * its size at the fit, `area` the area's size.
 */
export const keptInView = (
  z: IZoom,
  box: { x: number; y: number; w: number; h: number },
  area: { w: number; h: number },
): IZoom => {
  const keepX = Math.min(KEEP_PX, box.w * z.s);
  const keepY = Math.min(KEEP_PX, box.h * z.s);
  return {
    s: z.s,
    x: clamp(keepX - box.x - box.w * z.s, area.w - keepX - box.x, z.x),
    y: clamp(keepY - box.y - box.h * z.s, area.h - keepY - box.y, z.y),
  };
};
