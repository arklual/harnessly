import { MAX_INITIAL_PROMPT_LENGTH } from '@/lib/hl-initial-prompt';
import { stripControlChars } from '@/lib/terminal-safe-text';

/**
 * A conversation carried on by a new agent on another machine. Nothing of the history moves: the agent of the first
 * conversation writes a handoff note (a fork of its session answers, the conversation itself does not change), and the
 * new conversation starts from that note alone.
 */

/** What the agent of the conversation is asked; it answers from the context it has, without tools. */
export const HANDOFF_QUESTION = [
  'Этот разговор продолжит другой агент на другой машине. Он не увидит ничего из сказанного здесь, только твой ответ.',
  'Напиши ему передачу дел: полно по существу, без пересказа хода работы, не длиннее 700 слов. Это не краткий ответ на вопрос, а документ, по которому работу можно продолжить с того же места.',
  '',
  '1. Цель: чего хочет человек; его формулировки, где они важны.',
  '2. Что сделано и где лежит: репозитории, ветки, worktree, ключевые файлы (пути от корня репозитория), коммиты и MR; что запушено, а что осталось незакоммиченным.',
  '3. Решения и договорённости с человеком, его требования и запреты.',
  '4. Что осталось сделать, по порядку, и на чём именно работа остановилась.',
  '5. Найденные ловушки; что проверено, а что нет.',
  '6. Что запущено или лежит только на этой машине и не переедет: дев-серверы, фоновые процессы, файлы вне общей папки проектов.',
  '',
  'Секреты и токены не включай. Чего не знаешь, так и напиши, не додумывай.',
].join('\n');

/** The note takes most of the first message; the rest is the frame around it. */
export const HANDOFF_NOTE_MAX = MAX_INITIAL_PROMPT_LENGTH - 2_000;

const plain = (value: string): string => stripControlChars(value).replace(/\s+/g, ' ').trim();

export interface IHandoffSource {
  title: string;
  machineName: string;
  /** The link the first conversation opens by. */
  url: string;
  /** The handoff note its agent wrote. */
  note: string;
}

/** The first message of the new conversation. */
export const buildHandoffBrief = ({ title, machineName, url, note }: IHandoffSource): string => {
  const body = note.trim();
  const kept =
    body.length > HANDOFF_NOTE_MAX
      ? `${body.slice(0, HANDOFF_NOTE_MAX).trimEnd()}\n\n[передача дел обрезана: она длиннее ${HANDOFF_NOTE_MAX} символов]`
      : body;
  return [
    `Продолжаем работу из разговора «${plain(title).slice(0, 200)}» с машины ${plain(machineName).slice(0, 80)}: ${url}`,
    'Истории того разговора здесь нет. Ниже передача дел, которую написал его агент.',
    'Папка проектов у машин общая, но пути к ней могут отличаться: ищи репозитории по имени. Прежде чем что-то менять, сверь состояние (ветка, git status) с написанным, а процессы той машины считай незапущенными.',
    'Сначала коротко скажи, как понял задачу и с чего начнёшь, затем продолжай.',
    '',
    '--- Передача дел ---',
    kept,
  ].join('\n');
};
