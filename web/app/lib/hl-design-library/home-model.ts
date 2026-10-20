import { boardKeyOf } from '@/lib/hl-design-library/board-detect';
import type { TCheckStatus } from '@/types/server/check';
import { isAgentRunning } from '@/lib/hl-design-library/group';
import type {
  IArtifactAgent,
  ILibraryArtifact,
  ILibraryBoard,
  ILibraryClaim,
} from '@/lib/hl-design-library/types';

/**
 * The library as a section of its own (TCK-2946): what the project grid, the project page and the board page show,
 * worked out from the library list. Pure, shared by the components and the tests.
 */
export const BOARD_STATUS_LABEL = {
  ok: 'в порядке',
  warning: 'не загрузились файлы',
  error: 'ошибки',
  blank: 'пустой экран',
} as const satisfies Record<TCheckStatus, string>;

/** Chats at work on a project right now: busy, or waiting for the person. */
export const workingNow = (agents: readonly IArtifactAgent[]): IArtifactAgent[] =>
  agents.filter((agent) => agent.state === 'busy' || agent.state === 'needs-input');

export const NEW_CHAT = 'new' as const;

/** The chat a comment goes to when the person did not choose: the running one that was active last, else a new chat. */
export const defaultTarget = (agents: readonly IArtifactAgent[]): string => {
  const running = agents.filter((agent) => isAgentRunning(agent.state));
  const latest = [...running].sort((a, b) => (b.lastEventAt ?? 0) - (a.lastEventAt ?? 0))[0];
  return latest ? latest.tabId : NEW_CHAT;
};

/** A chosen chat that is gone from the list (closed, or never worked on this project) falls back to the default. */
export const resolveTarget = (chosen: string | null, agents: readonly IArtifactAgent[]): string =>
  chosen === NEW_CHAT || (chosen !== null && agents.some((agent) => agent.tabId === chosen))
    ? (chosen as string)
    : defaultTarget(agents);

const MINUTE_MS = 60_000;
const DAY_MINUTES = 24 * 60;
const RECENT_DAYS = 30;

/** «только что», «5 мин назад», «2 ч назад», «3 дн назад», then the date: the way the gallery says when a project last changed. */
export const relativeWhen = (ms: number, now: number = Date.now()): string => {
  const minutes = Math.floor(Math.max(0, now - ms) / MINUTE_MS);
  if (minutes < 1) return 'только что';
  if (minutes < 60) return `${minutes} мин назад`;
  if (minutes < DAY_MINUTES) return `${Math.floor(minutes / 60)} ч назад`;
  const days = Math.floor(minutes / DAY_MINUTES);
  if (days < RECENT_DAYS) return `${days} дн назад`;
  const sameYear = new Date(ms).getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat('ru', {
    day: 'numeric',
    month: 'long',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(ms);
};

/** «Роман правит «Выплаты»», and «и ещё 2» when more boards are being edited; the one touched last comes first. */
export const claimsLine = (claims: readonly ILibraryClaim[]): string => {
  const [first, ...rest] = [...claims].sort((a, b) => b.since - a.since);
  if (!first) return '';
  const head = `${first.person} правит «${first.board}»`;
  return rest.length > 0 ? `${head} и ещё ${rest.length}` : head;
};

/** The claim on a board, if some chat holds it or is seen editing it. */
export const claimOfBoard = (
  claims: readonly ILibraryClaim[],
  board: Pick<ILibraryBoard, 'title' | 'path'>,
): ILibraryClaim | null => claims.find((claim) => claim.board === boardKeyOf(board)) ?? null;

/** The muted line under a board's cover when a chat is at it: who, and in which chat. */
export const boardClaimCaption = (claim: ILibraryClaim | null): string =>
  claim ? `${claim.person} правит · чат «${claim.chatTitle}»` : '';

/** The muted line under a project's title: when it changed, and who is at it now (else that somebody is). */
export const projectCaption = (
  project: Pick<ILibraryArtifact, 'updatedAt' | 'agents' | 'claims'>,
  now: number = Date.now(),
): string => {
  const changed = project.updatedAt > 0 ? `изменён ${relativeWhen(project.updatedAt, now)}` : '';
  const working = claimsLine(project.claims) || (workingNow(project.agents).length > 0 ? 'идёт работа' : '');
  return [changed, working].filter(Boolean).join(' · ');
};

const plural = (n: number, one: string, few: string, many: string): string => {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} ${one}`;
  return mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? `${n} ${few}` : `${n} ${many}`;
};

export const boardsLabel = (n: number): string => plural(n, 'доска', 'доски', 'досок');

/** Two letters for a cover that has no picture. */
export const titleInitials = (title: string): string =>
  title
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase() || 'CD';
