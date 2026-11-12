/**
 * Whether a message came from the board's frame. The owner's board has the slot's origin. A guest's board is served
 * under a CSP sandbox and has an opaque origin: its messages say `null`, and only the frame's own window with exactly
 * that origin is believed (`*` is how the host addresses it, never how a message names itself).
 */
export const GUEST_ORIGIN = '*';
const OPAQUE = 'null';

/** A slot by path (`<appBase>/__pv/<n>-<key>/…` of the platform's own origin: the preview of a machine behind a hub). */
const SLOT_BY_PATH = /\/__pv\/\d-[0-9a-f]{32}(?:\/|$)/;

/**
 * The origin the board at `src` is addressed at and believed from. A guest's board and a board in a slot by path run
 * sandboxed on an opaque origin: a message addressed to the URL's origin never reaches them and theirs say `null`, so
 * they go by GUEST_ORIGIN. No address yet is GUEST_ORIGIN too (nothing is posted before a page loads).
 */
export const frameOrigin = (src: string | null, guest = false): string => {
  if (src === null || guest) return GUEST_ORIGIN;
  const url = new URL(src, window.location.href);
  return SLOT_BY_PATH.test(url.pathname) ? GUEST_ORIGIN : url.origin;
};

export const fromFrame = (
  event: { source: unknown; origin: string },
  frame: unknown,
  origin: string,
): boolean => {
  if (frame === null || frame === undefined || event.source !== frame) return false;
  return event.origin === (origin === GUEST_ORIGIN ? OPAQUE : origin);
};
