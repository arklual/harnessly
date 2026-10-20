import { memo, useId, useState } from 'react';
import { BUTTON_SIZE, BUTTON_VARIANT, TwButton, TwSpinner } from '@/components/agents/ui';
import type { ITimelineCommandOutput, ITimelineSlashCommand } from '@/types/timeline';
import { useHoldTimelinePosition } from '@/components/timeline/timeline-scroll-context';
import { isShellCommand } from '@/lib/hl-command-output';

const COLLAPSED_LINES = 12;

const pluralLines = (n: number): string => {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} строка`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} строки`;
  return `${n} строк`;
};

const CommandOutput = ({ output, isError }: { output: string; isError: boolean }) => {
  const holdPosition = useHoldTimelinePosition();
  const [expanded, setExpanded] = useState(false);
  const outputId = useId();
  const lines = output.split('\n');
  const collapsible = lines.length > COLLAPSED_LINES;
  const shown = collapsible && !expanded ? lines.slice(0, COLLAPSED_LINES).join('\n') : output;

  return (
    <div className="tw-cmd-body">
      <pre
        id={outputId}
        className="tw-cmd-output"
        data-error={isError || undefined}
        data-clipped={(collapsible && !expanded) || undefined}
      >
        {shown}
      </pre>
      {collapsible && (
        <TwButton
          variant={BUTTON_VARIANT.ghost}
          size={BUTTON_SIZE.sm}
          className="tw-cmd-toggle"
          aria-expanded={expanded}
          aria-controls={outputId}
          onClick={() => {
            holdPosition();
            setExpanded((v) => !v);
          }}
        >
          {expanded ? 'Свернуть' : `Показать всё · ${pluralLines(lines.length)}`}
        </TwButton>
      )}
    </div>
  );
};

interface ISlashCommandItemProps {
  entry: ITimelineSlashCommand | ITimelineCommandOutput;
}

/**
 * TCK-2967. A `!` line run in the agent's shell, drawn like Claude Code's bash mode: the command in a terminal card,
 * a sweeping line while it runs, its output sliding in once the transcript has it.
 */
const ShellCommandItem = ({ entry }: { entry: ITimelineSlashCommand }) => {
  let state = 'done';
  if (entry.pending || entry.output === undefined) state = 'running';
  else if (entry.isError) state = 'error';
  return (
    <div className="tw-shell" data-state={state}>
      <div className="tw-shell-head">
        <span className="tw-shell-bang" aria-hidden="true">
          !
        </span>
        <code className="tw-shell-command">{entry.args}</code>
        {state === 'running' && (
          <span className="tw-shell-status" role="status">
            выполняется
          </span>
        )}
        {state === 'error' && <span className="tw-shell-status">ошибка</span>}
      </div>
      {entry.output !== undefined && entry.output !== '' && (
        <div className="tw-shell-out">
          <CommandOutput output={entry.output} isError={entry.isError === true} />
        </div>
      )}
      {entry.output === '' && <div className="tw-shell-empty">Готово, без вывода</div>}
    </div>
  );
};

const SlashCommandItem = ({ entry }: ISlashCommandItemProps) => {
  if (entry.type === 'slash-command' && isShellCommand(entry)) return <ShellCommandItem entry={entry} />;
  if (entry.type === 'command-output') {
    return (
      <div className="tw-cmd" data-state={entry.isError ? 'error' : 'done'}>
        <div className="tw-cmd-head">
          <span className="tw-cmd-glyph" aria-hidden="true">
            /
          </span>
          <span className="tw-cmd-caption">Вывод команды</span>
        </div>
        <CommandOutput output={entry.output ?? ''} isError={entry.isError ?? false} />
      </div>
    );
  }

  const isError = entry.isError === true;
  let state = 'done';
  if (entry.pending) state = 'pending';
  else if (isError) state = 'error';

  return (
    <div className="tw-cmd" data-state={state}>
      <div className="tw-cmd-head">
        <span className="tw-cmd-glyph" aria-hidden="true">
          /
        </span>
        <span className="tw-cmd-name">{entry.name}</span>
        {entry.args && <span className="tw-cmd-args">{entry.args}</span>}
        {entry.pending && (
          <span className="tw-cmd-status" role="status">
            <TwSpinner />
            выполняется
          </span>
        )}
        {isError && <span className="tw-cmd-status">ошибка</span>}
      </div>
      {entry.output && <CommandOutput output={entry.output} isError={isError} />}
    </div>
  );
};

export default memo(SlashCommandItem);
