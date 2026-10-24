// The words of the Apps screen: what a row says under its title, its tag, the chip it becomes in a new chat. The
// machine sends facts (a project, a person, a flag, the day a row last moved); the page words them.
import { DAY, startOfDay } from '@/next/i18n/format';
import { plural, t } from '@/next/i18n';
import type { AppFeed, AppId, AppRow, AppSectionId } from '@/next/protocol/v2';
import { MENTION_KIND, type Mention } from '@/next/stores/mentions';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** The tabs of the screen, in order: the app and the icon of its tab. */
export const APP_TABS = [
  { id: 'tracker', icon: 'square-check-big' },
  { id: 'gitlab', icon: 'git-pull-request' },
] as const satisfies readonly { id: AppId; icon: string }[];

/** The names of the tracker's own states the page has words for; any other name is shown as the tracker spells it. */
const STATE_KEYS: Readonly<Record<string, string>> = {
  New: 'new',
  'In Progress': 'inProgress',
  Testing: 'testing',
  Done: 'done',
  Rejected: 'rejected',
};

/** Whole days a row has stood still. */
export const daysStill = (row: AppRow, now: number): number =>
  Math.max(0, Math.floor((now - row.updatedAt) / DAY));

/** «2 часа назад», «вчера», «6 дней назад»: when a row last moved. */
export const agoText = (at: number, now: number): string => {
  const ago = Math.max(0, now - at);
  if (ago < MINUTE) return t('next.apps.ago.now');
  if (ago < HOUR) return t('next.apps.ago.minutes', { n: Math.floor(ago / MINUTE) });
  const today = startOfDay(now);
  if (at >= today) return plural(Math.floor(ago / HOUR), 'next.apps.ago.hours');
  if (at >= today - DAY) return t('next.apps.ago.yesterday');
  return plural(Math.round((today - startOfDay(at)) / DAY), 'next.apps.ago.days');
};

const progressText = (row: AppRow): string => {
  if (!row.progress || row.progress.total === 0) return t('next.apps.noTasks');
  return plural(row.progress.total, 'next.apps.progress', { done: row.progress.done });
};

const reasonText = (row: AppRow): string | null => {
  if (row.flag === 'conflict')
    return row.target ? t('next.apps.why.conflict', { target: row.target }) : t('next.apps.why.conflictBare');
  if (row.flag === 'ci-failed') return t('next.apps.why.ci-failed');
  if (row.flag === 'no-reviewer') return t('next.apps.why.no-reviewer');
  return null;
};

type TMetaParts = (row: AppRow, now: number) => (string | null)[];

/** What goes under a title, by app and section; a part the row has nothing for is left out. */
const META: Readonly<Record<string, TMetaParts>> = {
  'tracker/epics': (row) => [progressText(row)],
  'tracker/stale': (row, now) => [row.person, plural(daysStill(row, now), 'next.apps.still')],
  'gitlab/review': (row, now) => [row.project, row.person, agoText(row.updatedAt, now)],
  'gitlab/stale': (row, now) => [row.project, plural(daysStill(row, now), 'next.apps.days'), reasonText(row)],
};

export const rowMeta = (app: AppId, section: AppSectionId, row: AppRow, now: number): string =>
  (META[`${app}/${section}`]?.(row, now) ?? []).filter((part): part is string => !!part).join(' · ');

/** The status tag of a row: the tracker's state, or what the merge request waits for. */
export const rowTag = (row: AppRow): string | null => {
  if (row.flag) return t(`next.apps.flag.${row.flag}`);
  if (!row.state) return null;
  const key = STATE_KEYS[row.state];
  return key ? t(`next.apps.state.${key}`) : row.state;
};

/** The text of the bar over the list: one row by its id, several by their number. */
export const barText = (app: AppId, picked: readonly AppRow[]): string => {
  const only = picked.length === 1 ? picked[0] : undefined;
  if (only) return only.id;
  if (app === 'gitlab') return t('next.apps.barMrs', { n: picked.length });
  return plural(picked.length, 'next.apps.barTasks');
};

/** A row as the chip it becomes in the field of a new chat. */
export const mentionOf = (app: AppId, row: AppRow): Mention => ({
  id: row.key,
  kind: app === 'gitlab' ? MENTION_KIND.mr : MENTION_KIND.task,
  label: `${row.id} · ${row.title}`,
  url: row.url,
});

export const rowsOf = (app: AppFeed): AppRow[] => app.sections.flatMap((section) => section.rows);
