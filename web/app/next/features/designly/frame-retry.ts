// A board's frame that got a refusal page instead of the board (the hub's frameSafe page, a refused slot) opens anew by
// itself: a fresh address takes a fresh key of the board's files and a hub that is back. The waits grow, so a machine
// that stays away is not asked every second.

const FIRST_MS = 2000;
const MOST_MS = 30000;

/** How long to wait before the attempt-th new opening (0 is the first). */
export const frameRetryDelay = (attempt: number): number =>
  Math.min(FIRST_MS * 2 ** Math.max(0, attempt), MOST_MS);

/** The frame's page says the hub or the machine refused it (hlViewError, kind «refused»). */
export const isFrameRefusal = (data: unknown): boolean => {
  if (typeof data !== 'object' || data === null || !('hlViewError' in data)) return false;
  const said = (data as { hlViewError: unknown }).hlViewError;
  return typeof said === 'object' && said !== null && (said as { kind?: unknown }).kind === 'refused';
};
