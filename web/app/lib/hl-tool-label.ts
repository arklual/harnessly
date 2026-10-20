import type { ITimelineToolCall } from '@/types/timeline';

export type TToolKind =
  | 'read'
  | 'edit'
  | 'create'
  | 'command'
  | 'search'
  | 'agent'
  | 'web'
  | 'plan'
  | 'skill'
  | 'integration'
  | 'other';

export interface IToolLabel {
  kind: TToolKind;
  verb: string;
  target: string;
  detail?: string;
  mono: boolean;
}

export const plural = (n: number, one: string, few: string, many: string) => {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
};

const splitPath = (path: string) => {
  const clean = path.replace(/\s+\(\+\d+, -\d+\)$/, '');
  const parts = clean.split('/').filter(Boolean);
  return { name: parts.at(-1) ?? clean, dir: parts.slice(-3, -1).join('/') };
};

const afterFirstWord = (summary: string) => summary.replace(/^\S+\s*/, '');

/** Human wording for one tool call, from the parser's compact summary. */
export const describeToolCall = (
  call: Pick<ITimelineToolCall, 'toolName' | 'summary' | 'filePath' | 'status'>,
): IToolLabel => {
  const pending = call.status === 'pending';
  const name = call.toolName;
  const summary = call.summary ?? '';
  if (name === 'Read') {
    const { name: file, dir } = splitPath(call.filePath ?? afterFirstWord(summary));
    return { kind: 'read', verb: pending ? 'Читает' : 'Прочитал', target: file, detail: dir, mono: true };
  }
  if (name === 'Edit' || name === 'MultiEdit' || name === 'NotebookEdit') {
    const creating = /^Create /.test(summary);
    const { name: file, dir } = splitPath(call.filePath ?? afterFirstWord(summary));
    const stat = summary.match(/\(\+(\d+), -(\d+)\)$/);
    return {
      kind: creating ? 'create' : 'edit',
      verb: creating ? (pending ? 'Создаёт' : 'Создал') : pending ? 'Правит' : 'Поправил',
      target: file,
      detail: stat ? `+${stat[1]} −${stat[2]}` : dir,
      mono: true,
    };
  }
  if (name === 'Write') {
    const { name: file, dir } = splitPath(call.filePath ?? afterFirstWord(summary));
    return { kind: 'create', verb: pending ? 'Пишет' : 'Записал', target: file, detail: dir, mono: true };
  }
  if (name === 'Bash')
    return {
      kind: 'command',
      verb: pending ? 'Выполняет' : 'Выполнил',
      target: summary.replace(/^\$\s*/, ''),
      mono: true,
    };
  if (name === 'Grep')
    return {
      kind: 'search',
      verb: pending ? 'Ищет в коде' : 'Искал в коде',
      target: afterFirstWord(summary).replace(/^"|"$/g, ''),
      mono: true,
    };
  if (name === 'Glob')
    return {
      kind: 'search',
      verb: pending ? 'Ищет файлы' : 'Искал файлы',
      target: afterFirstWord(summary).replace(/^"|"$/g, ''),
      mono: true,
    };
  if (name === 'Agent' || name === 'Task')
    return {
      kind: 'agent',
      verb: pending ? 'Субагент работает' : 'Субагент',
      target: afterFirstWord(summary),
      mono: false,
    };
  if (name === 'WebSearch')
    return {
      kind: 'web',
      verb: pending ? 'Ищет в сети' : 'Искал в сети',
      target: afterFirstWord(summary),
      mono: false,
    };
  if (name === 'WebFetch')
    return {
      kind: 'web',
      verb: pending ? 'Открывает' : 'Открыл',
      target: afterFirstWord(summary),
      mono: false,
    };
  if (name === 'TodoWrite' || name === 'TaskCreate' || name === 'TaskUpdate')
    return { kind: 'plan', verb: 'Обновил план', target: '', mono: false };
  if (name === 'Skill')
    return { kind: 'skill', verb: 'Подключил скилл', target: afterFirstWord(summary), mono: false };
  if (name === 'ToolSearch') return { kind: 'skill', verb: 'Подгрузил инструменты', target: '', mono: false };
  if (name.startsWith('mcp__')) {
    const [, server = '', tool = ''] = name.split('__');
    return {
      kind: 'integration',
      verb: server.replace(/^plugin_[^_]+_/, ''),
      target: tool.replace(/_/g, ' '),
      mono: false,
    };
  }
  return { kind: 'other', verb: name, target: afterFirstWord(summary), mono: false };
};

/** One-line summary of a burst of tool calls: «Прочитал 3 файла · выполнил 2 команды». */
export const summarizeToolGroup = (
  calls: Pick<ITimelineToolCall, 'toolName' | 'summary' | 'filePath' | 'status'>[],
) => {
  const counts = new Map<TToolKind, number>();
  const edited = new Set<string>();
  const restVerbs = new Set<string>();
  for (const call of calls) {
    const label = describeToolCall(call);
    counts.set(label.kind, (counts.get(label.kind) ?? 0) + 1);
    if (label.kind === 'edit' || label.kind === 'create') edited.add(label.target);
    if (label.kind === 'plan' || label.kind === 'skill')
      restVerbs.add(label.verb.charAt(0).toLowerCase() + label.verb.slice(1));
    if (label.kind === 'other') restVerbs.add(label.verb);
  }
  const parts: string[] = [];
  const n = (k: TToolKind) => counts.get(k) ?? 0;
  if (n('read')) parts.push(`прочитал ${n('read')} ${plural(n('read'), 'файл', 'файла', 'файлов')}`);
  if (edited.size)
    parts.push(
      edited.size === 1
        ? `правка в ${[...edited][0]}`
        : `правки в ${edited.size} ${plural(edited.size, 'файле', 'файлах', 'файлах')}`,
    );
  if (n('command')) parts.push(`${n('command')} ${plural(n('command'), 'команда', 'команды', 'команд')}`);
  if (n('search')) parts.push(`${n('search')} ${plural(n('search'), 'поиск', 'поиска', 'поисков')}`);
  if (n('agent')) parts.push(`${n('agent')} ${plural(n('agent'), 'субагент', 'субагента', 'субагентов')}`);
  if (n('web')) parts.push('веб');
  if (n('integration'))
    parts.push(`${n('integration')} ${plural(n('integration'), 'интеграция', 'интеграции', 'интеграций')}`);
  const rest = n('plan') + n('skill') + n('other');
  // The group header already shows the total, so a group of only these names what was done instead of «ещё N».
  if (rest && !parts.length) {
    const verbs = [...restVerbs];
    parts.push(verbs.slice(0, 2).join(' · ') + (verbs.length > 2 ? ' и др.' : ''));
  } else if (rest) parts.push(`ещё ${rest}`);
  const text = parts.join(' · ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};
