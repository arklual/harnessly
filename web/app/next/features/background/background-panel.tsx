// «В фоне» as the design draws it (.hx-side): at the top right of the stage, the agent's subagents and the commands it
// left running, each group folded into one line — who is there and how many run — and opened into rows with the state
// and a stop. A stop waits for the runtime: the row says «Останавливаем…» until the task's own event ends it.
import { useState } from 'react';
import type { BackgroundTask, Provider } from '@/next/protocol/v2';
import Icon from '@/next/ui/icon';
import { elapsed } from '@/next/i18n/format';
import { plural, t } from '@/next/i18n';
import '@/next/styles/background.css';

const GROUP = { subagent: 'subagent', command: 'command' } as const;
type TGroup = (typeof GROUP)[keyof typeof GROUP];

/** The design's row states: run, done, stopped (a failed task reads as stopped with its own word). */
const statusOf = (task: BackgroundTask): 'run' | 'done' | 'stopped' => {
  if (task.status === 'running') return 'run';
  if (task.status === 'done') return 'done';
  return 'stopped';
};

export interface IBackgroundPanelProps {
  tasks: readonly BackgroundTask[];
  state: 'open' | 'closing';
  now: number;
  /** Ids whose stop was asked and not answered yet. */
  stopping: ReadonlySet<string>;
  onStop: (task: BackgroundTask) => void;
  /** The chat's agent: its mark on a subagent. */
  provider: Provider;
}

const stateLabel = (task: BackgroundTask, now: number): string => {
  if (task.status === 'running') return elapsed(now - task.startedAt);
  if (task.status === 'done') return t('next.bg.done');
  if (task.status === 'failed') return t('next.bg.failed');
  return t('next.bg.stopped');
};

const summaryOf = (group: TGroup, tasks: readonly BackgroundTask[]): string => {
  const run = tasks.filter((x) => x.status === 'running').length;
  const done = tasks.filter((x) => x.status === 'done').length;
  const stopped = tasks.length - run - done;
  const parts: string[] = [];
  if (run) parts.push(plural(run, group === GROUP.subagent ? 'next.bg.agentsRun' : 'next.bg.commandsRun'));
  if (done) parts.push(plural(done, 'next.bg.countDone'));
  if (stopped) parts.push(plural(stopped, 'next.bg.countStopped'));
  return parts.join(' · ');
};

const Row = ({
  task,
  now,
  stopping,
  onStop,
}: {
  task: BackgroundTask;
  now: number;
  stopping: boolean;
  onStop: () => void;
}) => {
  const status = statusOf(task);
  const agent = task.kind === 'subagent';
  let last = '';
  if (stopping) last = t('next.bg.stopping');
  else if (task.devServer) last = t('next.bg.devServer');
  return (
    <div className="hx-bg__row" data-status={status}>
      <div className="hx-bg__main">
        <span className="hx-bg__txt">
          <span className="hx-bg__top">
            <span className="hx-bg__name">{task.title}</span>
            <span className="hx-bg__state">
              <span className="hx-bg__dot" />
              {stateLabel(task, now)}
            </span>
          </span>
          {last && <span className="hx-bg__last">{last}</span>}
        </span>
      </div>
      {status === 'run' && task.stoppable && (
        <button
          type="button"
          className="hx-bg__stop hx-tipped"
          disabled={stopping}
          aria-label={agent ? t('next.bg.stopAgent') : t('next.bg.stopCommand')}
          onClick={onStop}
        >
          <Icon name={stopping ? 'loader-circle' : 'circle-stop'} size="sm" />
          <span className="hx-tip" data-align="end">
            {agent ? t('next.bg.stopAgent') : t('next.bg.stopCommand')}
          </span>
        </button>
      )}
    </div>
  );
};

const BackgroundPanel = ({ tasks, state, now, stopping, onStop, provider }: IBackgroundPanelProps) => {
  const [open, setOpen] = useState<ReadonlySet<TGroup>>(() => new Set());
  const groups = (
    [
      { key: GROUP.subagent, label: t('next.bg.agents'), rows: tasks.filter((x) => x.kind === 'subagent') },
      { key: GROUP.command, label: t('next.bg.commands'), rows: tasks.filter((x) => x.kind === 'command') },
    ] as const
  ).filter((g) => g.rows.length > 0);

  const toggle = (key: TGroup) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <aside className="hx-side" data-state={state} aria-label={t('next.header.background')}>
      {groups.map((g) => (
        <div key={g.key} className="hx-side__sec" aria-expanded={open.has(g.key)}>
          <button type="button" className="hx-side__head" onClick={() => toggle(g.key)}>
            <span className="hx-side__label">{g.label}</span>
            <span className="hx-side__sum">
              <span className="hx-side__marks">
                {g.rows.slice(0, 4).map((task) => (
                  <span key={task.id} className="hx-side__mark" data-status={statusOf(task)}>
                    {task.kind === 'subagent' ? (
                      <i className="hx-agent" data-agent={provider} />
                    ) : (
                      <Icon name="square-terminal" size="sm" />
                    )}
                  </span>
                ))}
              </span>
              <span className="hx-side__text" data-run={g.rows.some((x) => x.status === 'running')}>
                {summaryOf(g.key, g.rows)}
              </span>
              <Icon name="chevron-down" size="sm" className="hx-side__chev" />
            </span>
          </button>
          <div className="hx-side__body">
            <div className="hx-side__clip">
              {g.rows.map((task) => (
                <Row
                  key={task.id}
                  task={task}
                  now={now}
                  stopping={stopping.has(task.id)}
                  onStop={() => onStop(task)}
                />
              ))}
            </div>
          </div>
        </div>
      ))}
    </aside>
  );
};

export default BackgroundPanel;
