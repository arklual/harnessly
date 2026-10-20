import { useState, type ReactNode } from 'react';
import type { IServerLog } from '@/lib/hl-preview/devtools/types';
import { useServerLog } from '@/hooks/use-preview-devtools';
import { useStickToBottom } from '@/components/agents/devtools/use-stick-to-bottom';

const sourceText = (source: NonNullable<IServerLog['source']>): string =>
  source.kind === 'tmux'
    ? `tmux ${source.session}:${source.pane} · ${source.command}`
    : `${source.path} · ${source.command}`;

const emptyText = (filtered: boolean, all: boolean): string => {
  if (filtered) return 'Под фильтр ничего не подходит.';
  return all ? 'Сервер пока ничего не вывел.' : 'Ошибок и предупреждений в выводе нет.';
};

interface IServerPanelProps {
  slot: string;
  machineId?: string;
  query: string;
  search: ReactNode;
}

/** The dev server's terminal: only the lines that look like problems, or all of it on request. */
export const ServerPanel = ({ slot, machineId, query, search }: IServerPanelProps) => {
  const [all, setAll] = useState(false);
  const { log, error } = useServerLog({ slot, machineId, active: true, all });
  const needle = query.trim().toLowerCase();
  const lines = (log?.lines ?? []).filter((line) => !needle || line.text.toLowerCase().includes(needle));
  const scrollRef = useStickToBottom<HTMLDivElement>(`${all}:${lines.length}:${lines.at(-1)?.text ?? ''}`);

  return (
    <div className="tw-devtools-server">
      <div className="tw-devtools-filters">
        <button
          type="button"
          className="tw-devtools-filter"
          aria-pressed={!all}
          onClick={() => setAll(false)}
        >
          Проблемы
        </button>
        <button type="button" className="tw-devtools-filter" aria-pressed={all} onClick={() => setAll(true)}>
          Показать весь вывод
        </button>
        {search}
      </div>
      {log?.source && (
        <p className="tw-devtools-server-source" title={sourceText(log.source)}>
          {sourceText(log.source)}
        </p>
      )}
      <div ref={scrollRef} className="tw-devtools-scroll">
        {error && (
          <p className="tw-devtools-empty tw-devtools-danger" role="alert">
            {error}
          </p>
        )}
        {!error && log === null && <p className="tw-devtools-empty">Читаю вывод dev-сервера…</p>}
        {!error && log && !log.source && (
          <p className="tw-devtools-empty">{log.reason ?? 'Не нашёл, куда пишет dev-сервер.'}</p>
        )}
        {!error && log?.source && lines.length === 0 && (
          <p className="tw-devtools-empty">{emptyText(needle !== '', all)}</p>
        )}
        {lines.length > 0 && (
          <pre className="tw-devtools-terminal" aria-label="Вывод dev-сервера">
            {lines.map((line, index) => (
              <span key={index} className="tw-devtools-terminal-line" data-level={line.level}>
                {line.text}
                {'\n'}
              </span>
            ))}
          </pre>
        )}
      </div>
    </div>
  );
};
