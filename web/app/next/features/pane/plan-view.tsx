// The plan the agent keeps (.hx-plan): how much of it is done with a meter, then its steps — done, the one in work,
// the ones ahead. A blocked step says so. The agent writes the plan; the pane only shows it.
import { useLayoutEffect, useRef } from 'react';
import type { Task, TaskStatus } from '@/next/protocol/v2';
import { t } from '@/next/i18n';

const ROW_STATE: Record<TaskStatus, string> = {
  completed: 'done',
  in_progress: 'run',
  pending: 'todo',
  blocked: 'todo',
};

export interface IPlanViewProps {
  /** null while it loads. */
  tasks: readonly Task[] | null;
  error: string | null;
  onRetry: () => void;
}

const PlanView = ({ tasks, error, onRetry }: IPlanViewProps) => {
  const meterRef = useRef<HTMLDivElement>(null);
  const done = tasks?.filter((x) => x.status === 'completed').length ?? 0;
  const all = tasks?.length ?? 0;

  useLayoutEffect(() => {
    meterRef.current?.style.setProperty('--fill', `${all ? Math.round((done / all) * 100) : 0}%`);
  }, [done, all]);

  if (tasks === null && error !== null)
    return (
      <div className="hx-tv" data-tool="plan">
        <div className="hx-tv__empty">
          {error}{' '}
          <button type="button" className="hx-tv__link" onClick={onRetry}>
            {t('next.designly.retry')}
          </button>
        </div>
      </div>
    );
  if (tasks === null)
    return (
      <div className="hx-tv" data-tool="plan" role="status" aria-label={t('next.plan.loading')}>
        <span className="hx-sk hx-plan__sk" />
        <span className="hx-sk hx-plan__sk" />
        <span className="hx-sk hx-plan__sk" />
      </div>
    );
  if (tasks.length === 0)
    return (
      <div className="hx-tv" data-tool="plan">
        <div className="hx-tv__empty">{t('next.plan.empty')}</div>
      </div>
    );
  return (
    <div className="hx-tv" data-tool="plan">
      <div className="hx-tv__sum">
        <span className="hx-tv__big">{t('next.plan.doneOf', { done, all })}</span>
        <span className="hx-tv__muted">{t('next.plan.done')}</span>
      </div>
      <div className="hx-meter" ref={meterRef} data-tone={done === all ? 'ok' : undefined}>
        <i />
      </div>
      <ol className="hx-plan">
        {tasks.map((task, i) => (
          <li key={task.id} className="hx-plan__row" data-st={ROW_STATE[task.status]} data-i={Math.min(i, 8)}>
            <span className="hx-plan__mark">
              <i className="hx-icon" data-size="sm" data-i="check" aria-hidden="true" />
            </span>
            <span>
              {task.subject}
              {task.status === 'blocked' && (
                <span className="hx-plan__blocked"> · {t('next.plan.blocked')}</span>
              )}
            </span>
          </li>
        ))}
      </ol>
      <p className="hx-tv__note">{t('next.plan.note')}</p>
    </div>
  );
};

export default PlanView;
