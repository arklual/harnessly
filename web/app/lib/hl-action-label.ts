import type { ICurrentAction } from '@/types/status';

const VERBS: Record<string, string> = {
  Read: 'Читает',
  Edit: 'Правит',
  MultiEdit: 'Правит',
  Write: 'Пишет',
  NotebookEdit: 'Правит',
  Bash: 'Выполняет',
  Grep: 'Ищет',
  Glob: 'Ищет файлы',
  Agent: 'Запускает субагента',
  Task: 'Запускает субагента',
  WebFetch: 'Открывает страницу',
  WebSearch: 'Ищет в сети',
  TodoWrite: 'Обновляет план',
  Skill: 'Подключает скилл',
};

export const describeAction = (action: ICurrentAction | null | undefined): string | null => {
  if (!action) return null;
  const name = action.toolName ?? '';
  const verb = VERBS[name] ?? (name.startsWith('mcp__') ? 'Вызывает интеграцию' : null);
  const summary = action.summary.trim();
  if (!verb) return summary || null;
  return summary ? `${verb} · ${summary}` : verb;
};
