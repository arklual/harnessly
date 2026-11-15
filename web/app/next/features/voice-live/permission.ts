// The agent of a spoken task asks for a permission (HRN-1483: during a call the voice-guard hook asks before an action
// that goes outside): the voice says what is asked and waits for «да» or «нет» instead of a card the person cannot see.
import type { Permission } from '@/next/protocol/v2';

/** A command longer than this is told by its start: nobody listens to a whole script. */
const SAY_MAX = 80;

/** The open permission the voice may answer: a tool's, with both a «once» and a «deny» to choose. */
export const voicePermission = (list: readonly Permission[]): Permission | null =>
  list.find(
    (p) =>
      p.kind === 'tool' &&
      p.options.some((o) => o.scope === 'once') &&
      p.options.some((o) => o.scope === 'deny'),
  ) ?? null;

/** What the agent wants to do, in a few words: its command, or the tool's name. */
export const permissionWhat = (p: Permission): string => {
  const what = (p.command ?? p.tool ?? '').replace(/\s+/g, ' ').trim();
  return what.length > SAY_MAX ? `${what.slice(0, SAY_MAX - 1)}…` : what;
};

/** The option a «да» or a «нет» picks. */
export const permissionOption = (p: Permission, allow: boolean): string | null =>
  p.options.find((o) => o.scope === (allow ? 'once' : 'deny'))?.id ?? null;
