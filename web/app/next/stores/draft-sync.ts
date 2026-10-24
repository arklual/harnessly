// What each draft was when this device last agreed with the machine about it (its base: the revision and the text of
// that revision), and the rules that decide between the field and a draft written on another device. The field is
// pristine while its text is still its base's: only then may a draft from elsewhere replace it. A field the person
// changed keeps its text, takes the newer revision as its base, and its next write wins. Kept in IndexedDB with the
// draft, so a reload knows which revision its text came from.

import { createKeyedStore } from '@/next/core/store';
import type { Draft } from '@/next/protocol/v2';
import type { DraftKey } from '@/next/stores/drafts';

export interface DraftBase {
  rev: number;
  text: string;
}

export const draftBaseStore = createKeyedStore<DraftKey, DraftBase>();

/** The text of no revision: a field this device never synced counts as pristine while it is empty. */
const NOTHING = '';

/** The field is as its base left it: nothing typed here since. */
export const isPristine = (local: string, base: DraftBase | undefined): boolean =>
  local === (base ? base.text : NOTHING);

export const REMOTE = {
  /** Older than or the same as what this device already has: nothing to do. */
  ignore: 'ignore',
  /** The field had not changed: it takes the other device's text. */
  take: 'take',
  /** The field changed here: it keeps its text, the remote revision becomes the base; write it again if it differs. */
  keep: 'keep',
} as const;
export type RemoteVerdict = (typeof REMOTE)[keyof typeof REMOTE];

/**
 * A draft from the machine against the field. `busy`: a write of this field is on its way, so the field is not
 * pristine whatever its text (it holds what that write carries).
 */
export function judgeRemote(
  local: string,
  base: DraftBase | undefined,
  remote: Pick<Draft, 'rev' | 'text'>,
  busy: boolean,
): RemoteVerdict {
  if (base && remote.rev <= base.rev) return REMOTE.ignore;
  if (!busy && isPristine(local, base)) return REMOTE.take;
  return REMOTE.keep;
}

/** The write the field needs, or null when the machine already has its text. */
export function nextWrite(local: string, base: DraftBase | undefined): { text: string; rev: number } | null {
  if (isPristine(local, base)) return null;
  return { text: local, rev: (base ? base.rev : 0) + 1 };
}
