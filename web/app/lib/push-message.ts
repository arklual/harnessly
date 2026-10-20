import { appConfig } from '@/platform/config';
export type TPushKind = 'done' | 'question' | 'test' | 'doc' | 'design' | 'release';

/** What the service worker and the in-app toast both render; one shape for every channel. */
export interface IPushMessage {
  kind: TPushKind;
  title: string;
  body: string;
  conversationTitle: string;
  detail: string;
  provider: string;
  tabId: string;
  /** Machine of the tab when the sender knows it; the click then opens the conversation by its exact address. */
  machineId?: string;
  workspaceId: string;
  agentSessionId: string | null;
  tag: string;
  at: number;
  /** TCK-2491: where a click leads when it is not a conversation tab (a document thread, a board sent to the phone). */
  url?: string;
}

export const PUSH_KIND_LABELS: Record<TPushKind, string> = {
  done: 'Готово',
  question: 'Ждёт ответа',
  test: 'Проверка',
  doc: 'Документ',
  design: 'Макет',
  release: 'Обновление',
};

export const clip = (text: string, max: number): string => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
};

export const buildTestPushMessage = (): IPushMessage => ({
  kind: 'test',
  title: 'Уведомления включены',
  body: 'Так будет выглядеть сообщение, когда агент закончит работу или задаст вопрос.',
  conversationTitle: appConfig().productName,
  detail: 'Так будет выглядеть сообщение, когда агент закончит работу или задаст вопрос.',
  provider: 'claude',
  tabId: '',
  workspaceId: '',
  agentSessionId: null,
  tag: 'hl:test',
  at: Date.now(),
});

export interface IDesignPushInput {
  /** Name of the board: the push reads «Посмотрите мобильную версию: <название>». */
  title: string;
  /** Where a tap leads (`designLinkPath`). */
  url: string;
  /** One notification per board: a second send of the same board replaces the first. */
  tag: string;
}

const DESIGN_TITLE_MAX = 90;

/** TCK-2840. A board of the design library sent to the phone: a plain push with a target `url`, like a doc thread's. */
export const buildDesignPushMessage = ({ title, url, tag }: IDesignPushInput): IPushMessage => {
  const body = `Посмотрите мобильную версию: ${clip(title, DESIGN_TITLE_MAX)}`;
  return {
    kind: 'design',
    title: 'Claude Design',
    body,
    conversationTitle: 'Claude Design',
    detail: body,
    provider: 'claude',
    tabId: '',
    workspaceId: '',
    agentSessionId: null,
    tag: `hl:${tag}`,
    at: Date.now(),
    url,
  };
};

/** TCK-2899. A new release of the pages reached the gateway: a tap reloads the app onto it. */
export const buildReleasePushMessage = (version: string | null): IPushMessage => {
  const body = version ? `Версия ${version} — нажмите, чтобы обновить` : 'Нажмите, чтобы обновить';
  return {
    kind: 'release',
    title: `Вышла новая версия ${appConfig().productName}`,
    body,
    conversationTitle: appConfig().productName,
    detail: body,
    provider: 'claude',
    tabId: '',
    workspaceId: '',
    agentSessionId: null,
    tag: 'hl:release',
    at: Date.now(),
  };
};
