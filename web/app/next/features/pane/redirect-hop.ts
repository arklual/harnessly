// A site of the pane's browser that redirects to another one (HRN-678): the slot never follows a redirect to another
// origin, it shows an offer page. A hop between our sites — the site, its sign-in (Keycloak, Teleport) and back — the
// tab follows by itself in place of the page, so a sign-in goes through in the pane; any other site waits for the
// person on the offer page. A loop of redirects stops after a few hops.
import { LINK_PLACE, linkPlace } from '@/next/features/chat/pane-sites';

/** Hops followed in a row before the tab stops and leaves the offer page to the person. */
export const MAX_HOPS = 8;
/** Hops this far apart are not a loop. */
export const HOP_WINDOW_MS = 30_000;

/** Whether the tab follows a redirect to this address: one of the pane's sites, or a sign-in host of ours (https). */
export const followsRedirect = (
  url: string,
  sites: readonly string[],
  signInHosts: readonly string[],
): boolean => {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password) return false;
  if (u.protocol === 'https:' && signInHosts.some((h) => h.toLowerCase() === u.host.toLowerCase()))
    return true;
  return linkPlace(url, sites) === LINK_PLACE.pane;
};

/** Counts the hops of a tab: true while it may take one more now. */
export const makeHops = (max = MAX_HOPS, windowMs = HOP_WINDOW_MS) => {
  let times: number[] = [];
  return (now: number): boolean => {
    times = times.filter((at) => now - at < windowMs);
    if (times.length >= max) return false;
    times.push(now);
    return true;
  };
};
