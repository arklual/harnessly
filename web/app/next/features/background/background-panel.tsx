// The right column of a chat (the design's .hx-side): Claude's recap of the session on top, then its subagents and the commands
// it left running, each group folded into one line — what it is and how many run — and opened into rows. A subagent's
// row says what it is, how long it has gone and the model and depth it runs on, nothing of its steps; a command's, how long.
// Of the subagents five rows show at first (the running ones, then the latest) and «Ещё N» opens the rest by height.
// A stop waits for the runtime: the row says «Останавливаем…» until the task's own event ends it.
import { forwardRef, useState } from 'react';
import type { BackgroundTask, Recap } from '@/next/protocol/v2';
import { splitAgents } from '@/next/features/background/agent-order';
import RecapCard from '@/next/features/background/recap-card';
import { effortLabel, shortModelName } from '@/next/features/composer/agents';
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
  recap: Recap | null;
  /** The column is on screen (it has room, or the person asked for it); off, it waits out of sight with its width. */
  shown: boolean;
  now: number;
  /** Ids whose stop was asked and not answered yet. */
  stopping: ReadonlySet<string>;
  onStop: (task: BackgroundTask) => void;
}

const OVER_WORD = {
  done: 'next.bg.done',
  failed: 'next.bg.failed',
  stopped: 'next.bg.stopped',
} as const;

/** A running task says how long it has gone; one that is over says how it ended and how long it took. */
const stateLabel = (task: BackgroundTask, now: number): string => {
  if (task.status === 'running') return elapsed(now - task.startedAt);
  const word = t(OVER_WORD[task.status]);
  if (task.endedAt === null || task.endedAt <= task.startedAt) return word;
  return `${word} · ${elapsed(task.endedAt - task.startedAt)}`;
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

/** «Sonnet 5.5 · Высокое»: the model a subagent runs on and its depth, whichever the agent said. */
const runsOn = (task: BackgroundTask): string => {
  const parts: string[] = [];
  if (task.model) parts.push(shortModelName(task.model));
  if (task.effort) parts.push(effortLabel(task.effort));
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
  const on = agent ? runsOn(task) : '';
  // A subagent's row is quiet: no current tool or last words, only what it runs on. A command keeps its own line.
  let last = agent ? '' : (task.last ?? '');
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
          {(on || last) && (
            <span className="hx-bg__sub">
              {on && <span className="hx-bg__on">{on}</span>}
              {last && <span className="hx-bg__last">{last}</span>}
            </span>
          )}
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

const BackgroundPanel = forwardRef<HTMLElement, IBackgroundPanelProps>(
  ({ tasks, recap, shown, now, stopping, onStop }, ref) => {
    // Every group starts open: the column is there to be read, a fold is the person's.
    const [folded, setFolded] = useState<ReadonlySet<TGroup>>(() => new Set());
    // The subagents past the fifth row: folded until «Ещё N» is pressed.
    const [more, setMore] = useState(false);
    const agents = tasks.filter((x) => x.kind === 'subagent');
    const commands = tasks.filter((x) => x.kind === 'command');
    const split = splitAgents(agents);
    const groups = (
      [
        { key: GROUP.subagent, label: t('next.bg.agents'), rows: agents, head: split.head, rest: split.rest },
        { key: GROUP.command, label: t('next.bg.commands'), rows: commands, head: commands, rest: [] },
      ] as const
    ).filter((g) => g.rows.length > 0);

    const row = (task: BackgroundTask) => (
      <Row key={task.id} task={task} now={now} stopping={stopping.has(task.id)} onStop={() => onStop(task)} />
    );

    const toggle = (key: TGroup) =>
      setFolded((current) => {
        const next = new Set(current);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });

    return (
      <aside ref={ref} className="hx-side" data-shown={shown} aria-label={t('next.header.background')}>
        <RecapCard recap={recap} now={now} />
        {groups.map((g) => (
          <div key={g.key} className="hx-side__sec" aria-expanded={!folded.has(g.key)}>
            <button type="button" className="hx-side__head" onClick={() => toggle(g.key)}>
              <span className="hx-side__label">{g.label}</span>
              <span className="hx-side__text" data-run={g.rows.some((x) => x.status === 'running')}>
                {summaryOf(g.key, g.rows)}
              </span>
              <Icon name="chevron-down" size="sm" className="hx-side__chev" />
            </button>
            <div className="hx-side__body">
              <div className="hx-side__clip">
                {g.head.map(row)}
                {g.rest.length > 0 && (
                  <>
                    <div className="hx-side__rest" data-open={more}>
                      <div className="hx-side__rest-clip" inert={!more || undefined}>
                        {g.rest.map(row)}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="hx-side__more"
                      aria-expanded={more}
                      onClick={() => setMore((v) => !v)}
                    >
                      {more ? t('next.bg.moreLess') : t('next.bg.more', { n: g.rest.length })}
                      <Icon name="chevron-down" size="sm" className="hx-side__more-chev" />
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        ))}
      </aside>
    );
  },
);
BackgroundPanel.displayName = 'BackgroundPanel';

export default BackgroundPanel;
