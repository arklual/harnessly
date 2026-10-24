// The subagents a turn started (.hx-subs): a head, a row for each agent — its kind, its topic, «Открыть» and where it
// is — and, once an agent has returned, the first lines of what it said with the rest on a click.
import { memo, useState } from 'react';
import Md from '@/next/features/chat/md';
import type { SubagentEntry } from '@/next/features/chat/types';
import { excerptOf } from '@/next/features/subagents/excerpt';
import { openSubagent } from '@/next/features/subagents/open';
import { duration } from '@/next/i18n/format';
import { plural, t } from '@/next/i18n';
import Icon, { type TIconName } from '@/next/ui/icon';
import '@/next/styles/subagents.css';

const STATUS_ICONS: Record<SubagentEntry['status'], TIconName> = {
  running: 'loader-circle',
  done: 'circle-check',
  failed: 'circle-alert',
};

/** What a row says besides the agent's name: its topic, the model it runs on and, once done, how long it took. */
export const subagentNote = (entry: SubagentEntry): string =>
  [entry.description, entry.model, entry.durationMs === null ? '' : duration(entry.durationMs)]
    .filter(Boolean)
    .join(' · ');

/** The agent's kind or its own name; an agent that gave neither is the general one. */
export const subagentName = (entry: SubagentEntry): string => entry.agentType || t('next.subs.general');

const Result = ({ entry }: { entry: SubagentEntry }) => {
  const [full, setFull] = useState(false);
  const output = entry.output;
  if (!output || !output.text.trim()) return null;
  const excerpt = excerptOf(output.text);
  return (
    <div className="hx-subs__out" data-full={full}>
      <Md md={full ? output.text : excerpt.text} />
      {full && output.truncated && (
        <div className="hx-subs__cut">
          {t('next.tool.truncated', { shown: output.truncated.shown, total: output.truncated.total })}
        </div>
      )}
      {excerpt.more && (
        <button type="button" className="hx-tv__link" onClick={() => setFull((value) => !value)}>
          {full ? t('next.subs.collapse') : t('next.subs.showAll')}
        </button>
      )}
    </div>
  );
};

const SubItem = ({ entry }: { entry: SubagentEntry }) => (
  <div className="hx-subs__item">
    <button
      type="button"
      className="hx-subs__row"
      data-status={entry.status}
      onClick={() => openSubagent(entry.agentId)}
    >
      <i className="hx-agent" data-agent="claude" aria-hidden="true" />
      <span className="hx-subs__name">{subagentName(entry)}</span>
      <span className="hx-subs__note">{subagentNote(entry)}</span>
      <span className="hx-spacer" />
      <span className="hx-subs__open">{t('next.subs.open')}</span>
      <Icon name={STATUS_ICONS[entry.status]} size="sm" className="hx-subs__status" />
    </button>
    <Result entry={entry} />
  </div>
);

/** Subagents that follow each other in a turn are one block. */
const SubsBlock = ({ agents }: { agents: SubagentEntry[] }) => (
  <div className="hx-subs">
    <div className="hx-subs__head">
      <Icon name="workflow" size="sm" />
      {plural(agents.length, 'next.subs.title')}
    </div>
    {agents.map((entry) => (
      <SubItem key={entry.id} entry={entry} />
    ))}
  </div>
);

export default memo(SubsBlock);
