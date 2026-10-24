// The session's /goal at the head of the right column: its words, larger than anything beside them, and under them
// where it stands (active, paused, reached) and how long it has been set. A long goal folds to a few lines.
import { useState } from 'react';
import type { Goal } from '@/next/protocol/v2';
import { age } from '@/next/i18n/format';
import { t } from '@/next/i18n';

/** A goal longer than this many characters folds, with a button to open it. */
const FOLD_AT = 160;

export interface IGoalBlockProps {
  goal: Goal;
  now: number;
}

const GoalBlock = ({ goal, now }: IGoalBlockProps) => {
  const [open, setOpen] = useState(false);
  const long = goal.text.length > FOLD_AT;
  return (
    <section className="hx-goal" data-status={goal.status} aria-label={t('next.goal.label')}>
      <p className="hx-goal__text" data-open={open || !long}>
        {goal.text}
      </p>
      <div className="hx-goal__line">
        <span className="hx-goal__dot" />
        <span className="hx-goal__state">{t(`next.goal.${goal.status}`)}</span>
        <span className="hx-goal__age">{age(Math.max(0, now - goal.since))}</span>
        {long && (
          <button type="button" className="hx-goal__more" onClick={() => setOpen((v) => !v)}>
            {open ? t('next.goal.less') : t('next.goal.more')}
          </button>
        )}
      </div>
    </section>
  );
};

export default GoalBlock;
