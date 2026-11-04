import { useSyncExternalStore } from 'react';

/** The desktop sidebar folded to a rail; per device. */
const RAIL_KEY = 'hx-sidebar-collapsed';

const listeners = new Set<() => void>();
let folded: boolean | null = null;

const read = (): boolean => {
  try {
    return localStorage.getItem(RAIL_KEY) === '1';
  } catch {
    return false;
  }
};

const write = (value: boolean) => {
  try {
    localStorage.setItem(RAIL_KEY, value ? '1' : '0');
  } catch {
    // Private mode or full storage: the rail still folds for this page.
  }
};

const snapshot = (): boolean => (folded ??= read());

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/**
 * Folds the sidebar to its rail and opens it again. The state lives here and not in the shell: the toggle then
 * re-renders only what draws the rail, not the whole shell with the chat in it, so the click's frame stays short.
 */
const set = (value: boolean) => {
  folded = value;
  write(folded);
  for (const listener of [...listeners]) listener();
};

/** The sidebar was folded for a design opened full screen, and opens again when the person leaves it. */
let foldedForDesign = false;

export const toggleRail = () => {
  foldedForDesign = false;
  set(!snapshot());
};

/**
 * A design opened full screen from the right pane takes the whole window: the open sidebar folds to its rail, and the
 * person can still open it there (HRN-673).
 */
export const foldRailForDesign = () => {
  if (snapshot()) return;
  foldedForDesign = true;
  set(true);
};

/** Out of the design: the sidebar folded for it opens again, unless the person changed it meanwhile. */
export const restoreRailAfterDesign = () => {
  if (!foldedForDesign) return;
  foldedForDesign = false;
  set(false);
};

export const useRail = (): boolean => useSyncExternalStore(subscribe, snapshot, () => false);
