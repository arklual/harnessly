// The order of the subagents in the right column and how many of them show before «Ещё N»: the ones still running come
// first, then the most recently started; a long list shows only its first few rows until the person opens the rest.
import type { BackgroundTask } from '@/next/protocol/v2';

/** The rows of subagents shown before the fold. */
export const AGENTS_FIRST = 5;

/** Running first, then the newest start; a copy, the store's list is not touched. */
export const orderAgents = (tasks: readonly BackgroundTask[]): BackgroundTask[] =>
  [...tasks].sort((a, b) => {
    const runA = a.status === 'running' ? 1 : 0;
    const runB = b.status === 'running' ? 1 : 0;
    return runB - runA || b.startedAt - a.startedAt;
  });

/** The rows that show at once and the rest behind the fold. */
export const splitAgents = (
  tasks: readonly BackgroundTask[],
  first: number = AGENTS_FIRST,
): { head: BackgroundTask[]; rest: BackgroundTask[] } => {
  const ordered = orderAgents(tasks);
  return { head: ordered.slice(0, first), rest: ordered.slice(first) };
};
