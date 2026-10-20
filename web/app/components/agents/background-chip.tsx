import dayjs from 'dayjs';
import { Activity, AlarmClock, Bot, SquareTerminal } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { POPOVER_SIDE, TwPopover, twPopoverTriggerProps } from '@/components/agents/ui';
import useBackgroundTasks from '@/hooks/use-background-tasks';
import type { IBackgroundTask, TBackgroundKind } from '@/types/server/hl-background';

const KIND: Record<TBackgroundKind, { icon: typeof Bot; one: string; few: string; many: string }> = {
  shell: { icon: SquareTerminal, one: 'шелл', few: 'шелла', many: 'шеллов' },
  monitor: { icon: Activity, one: 'монитор', few: 'монитора', many: 'мониторов' },
  agent: { icon: Bot, one: 'агент', few: 'агента', many: 'агентов' },
  wakeup: { icon: AlarmClock, one: 'будильник', few: 'будильника', many: 'будильников' },
};

const KIND_ORDER = ['shell', 'monitor', 'agent', 'wakeup'] as const;

const plural = (n: number, kind: TBackgroundKind) => {
  const k = KIND[kind];
  const word =
    n % 10 === 1 && n % 100 !== 11
      ? k.one
      : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)
        ? k.few
        : k.many;
  return `${n} ${word}`;
};

export const backgroundSummary = (tasks: IBackgroundTask[]) =>
  KIND_ORDER.map((kind) => [kind, tasks.filter((t) => t.kind === kind).length] as const)
    .filter(([, n]) => n > 0)
    .map(([kind, n]) => plural(n, kind))
    .join(' · ');

const TaskRow = ({ task }: { task: IBackgroundTask }) => {
  const Icon = KIND[task.kind].icon;
  const when =
    task.kind === 'wakeup' && task.until
      ? `в ${dayjs(task.until).format('HH:mm')}`
      : task.startedAt
        ? dayjs(task.startedAt).fromNow()
        : '';
  return (
    <li className={`tw-bg-task tw-bg-${task.kind}`}>
      <span className="tw-bg-task-icon">
        <Icon aria-hidden="true" />
      </span>
      <span className="tw-bg-task-label">{task.label || KIND[task.kind].one}</span>
      {when && <small>{when}</small>}
    </li>
  );
};

/**
 * What the agent keeps running after its turn, the way Claude Code shows it in its footer: a quiet control like
 * the context ring beside it, the icon of what runs and how many; the list opens in the shared glass popover.
 */
const BackgroundChip = ({ tabId }: { tabId: string | null }) => {
  const tasks = useBackgroundTasks(tabId);
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverId = useId();
  if (tasks.length === 0) return null;
  const summary = backgroundSummary(tasks);
  const kinds = KIND_ORDER.filter((kind) => tasks.some((task) => task.kind === kind));
  // The chip sits inside the clickable header row; its clicks must not toggle the session details.
  return (
    <span
      className="tw-bg-chip-wrap"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <button
        ref={triggerRef}
        type="button"
        className="tw-bg-chip"
        title={`В фоне: ${summary}`}
        aria-label={`В фоне: ${summary}`}
        {...twPopoverTriggerProps(open, popoverId)}
        onClick={() => setOpen((value) => !value)}
      >
        {kinds.map((kind) => {
          const Icon = KIND[kind].icon;
          return <Icon key={kind} className={`tw-bg-${kind}-icon`} aria-hidden="true" />;
        })}
        <span>{tasks.length}</span>
      </button>
      <TwPopover
        id={popoverId}
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={triggerRef}
        side={POPOVER_SIDE.top}
        align="start"
        title={`В фоне · ${summary}`}
        className="tw-bg-pop"
      >
        <ul className="tw-bg-list">
          {tasks.map((task) => (
            <TaskRow key={task.id} task={task} />
          ))}
        </ul>
      </TwPopover>
    </span>
  );
};

/** The same list as a section of the composer's session sheet on a phone, where a popover in a sheet would not fit. */
export const BackgroundTasksSection = ({ tabId }: { tabId: string | null }) => {
  const tasks = useBackgroundTasks(tabId);
  if (tasks.length === 0) return null;
  return (
    <section className="tw-csheet-section">
      <h3 className="tw-csheet-heading">В фоне · {backgroundSummary(tasks)}</h3>
      <ul className="tw-bg-list">
        {tasks.map((task) => (
          <TaskRow key={task.id} task={task} />
        ))}
      </ul>
    </section>
  );
};

export default BackgroundChip;
