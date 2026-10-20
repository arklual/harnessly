import { PROVIDER_LABELS, type TProviderStatus } from '@/components/agents/provider-icon';
import { compactAge } from '@/lib/hl-compact-time';
import { STATUS_TONE, statusTone, type TStatusTone } from '@/lib/hl-status-tone';

export { STATUS_TONE, statusTone, type TStatusTone };

export const RAIL_TOOLTIP_KIND = {
  action: 'action',
  conversation: 'conversation',
  project: 'project',
} as const;

const STATUS_WORDS: Record<TProviderStatus, string> = {
  idle: '',
  working: 'Работает',
  'needs-input': 'Ждёт ответа',
  ready: 'Готово к просмотру',
  done: 'Готово',
  failed: 'Ошибка',
  gone: 'Не подключён',
};

const OFFLINE_LABEL = 'Не подключён';

export interface IRailFact {
  label: string;
  value: string;
}

export interface IRailTooltipStatus {
  tone: TStatusTone;
  label: string;
}

export interface IRailTooltip {
  title: string;
  description?: string;
  shortcut?: string;
  status: IRailTooltipStatus | null;
  facts: IRailFact[];
  /** The same content as one plain sentence: the trigger's accessible description. */
  text: string;
}

export type TRailTooltipInput =
  | {
      kind: typeof RAIL_TOOLTIP_KIND.action;
      title: string;
      description?: string;
      shortcut?: string;
      facts?: IRailFact[];
    }
  | {
      kind: typeof RAIL_TOOLTIP_KIND.conversation;
      title: string;
      provider: string;
      status: TProviderStatus;
      machineName?: string | null;
      updatedAt?: number;
      shortcut?: string;
      /** Why the conversation cannot be reached right now (machine away, chat removed). */
      unavailable?: string;
    }
  | {
      kind: typeof RAIL_TOOLTIP_KIND.project;
      name: string;
      count: number;
      summary: { status: TProviderStatus; count: number } | null;
    };

const agoText = (at: number, now: number): string => {
  const age = compactAge(at, now);
  return age === 'сейчас' ? 'только что' : `${age} назад`;
};

const sentence = (tip: Omit<IRailTooltip, 'text'>): string =>
  [tip.title, tip.status?.label, tip.description, ...tip.facts.map((fact) => `${fact.label}: ${fact.value}`)]
    .filter(Boolean)
    .join('. ')
    .concat(tip.shortcut ? `. ${tip.shortcut}` : '');

const finish = (tip: Omit<IRailTooltip, 'text'>): IRailTooltip => ({ ...tip, text: sentence(tip) });

const conversationTooltip = (
  input: Extract<TRailTooltipInput, { kind: 'conversation' }>,
  now: number,
): IRailTooltip => {
  const offline = Boolean(input.unavailable) || input.status === 'gone';
  const tone = offline ? STATUS_TONE.offline : statusTone(input.status);
  const facts: IRailFact[] = [{ label: 'Агент', value: PROVIDER_LABELS[input.provider] ?? input.provider }];
  if (input.machineName) facts.push({ label: 'Машина', value: input.machineName });
  if (input.updatedAt) facts.push({ label: 'Активность', value: agoText(input.updatedAt, now) });
  return finish({
    title: input.title,
    description: input.unavailable ?? (input.status === 'gone' ? 'Процесс агента остановлен' : undefined),
    shortcut: input.shortcut,
    status: tone ? { tone, label: offline ? OFFLINE_LABEL : STATUS_WORDS[input.status] } : null,
    facts,
  });
};

const projectTooltip = (input: Extract<TRailTooltipInput, { kind: 'project' }>): IRailTooltip => {
  const tone = input.summary ? statusTone(input.summary.status) : null;
  return finish({
    title: input.name,
    description: 'Проект',
    status:
      tone && input.summary
        ? { tone, label: `${STATUS_WORDS[input.summary.status]}: ${input.summary.count}` }
        : null,
    facts: [{ label: 'Разговоров', value: input.count > 0 ? String(input.count) : 'нет' }],
  });
};

/** `now` is read by conversations only (their last activity is relative to it). */
export const railTooltipOf = (input: TRailTooltipInput, now = 0): IRailTooltip => {
  if (input.kind === RAIL_TOOLTIP_KIND.conversation) return conversationTooltip(input, now);
  if (input.kind === RAIL_TOOLTIP_KIND.project) return projectTooltip(input);
  return finish({
    title: input.title,
    description: input.description,
    shortcut: input.shortcut,
    status: null,
    facts: input.facts ?? [],
  });
};
