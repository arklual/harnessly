// An app view's part of the machine's journal (HRN-976): which source its lines are, and what the machine knows of why
// a view did not connect, for the card and the debug section to say.
import { platformPath, runtimePath } from '@/next/core/net/machine';
import type { TJournalSource } from '@/next/core/journal';
import type { MachineId } from '@/next/protocol/v2';

/** Sinopia, the builtin app, has lines of its own source. */
export const SINOPIA_APP = 'harnessly.sinopia';

export const journalSource = (appId: string): TJournalSource => (appId === SINOPIA_APP ? 'sinopia' : 'app');

/** How long the page waits for the machine's answer before it says the plain words. */
export const REASON_WAIT_MS = 2500;

/**
 * The last error the machine's journal holds for the app (and chat) since the view was mounted, in a few words
 * («скрипт __hl/bridge-shim.js: 401»); "" when it knows none or does not answer in time.
 */
export const journalReason = async (
  m: MachineId,
  app: string,
  chat: string | null,
  since: number,
  fetcher: typeof fetch = fetch,
): Promise<string> => {
  const q = new URLSearchParams({ app, since: String(since) });
  if (chat !== null) q.set('chat', chat);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), REASON_WAIT_MS);
  try {
    const res = await fetcher(runtimePath(platformPath(`/journal/reason?${q.toString()}`), m), {
      credentials: 'same-origin',
      signal: ctl.signal,
    });
    if (!res.ok) return '';
    const body: unknown = await res.json().catch(() => null);
    const reason = typeof body === 'object' && body !== null && 'reason' in body ? body.reason : '';
    return typeof reason === 'string' ? reason.slice(0, 300) : '';
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
};
