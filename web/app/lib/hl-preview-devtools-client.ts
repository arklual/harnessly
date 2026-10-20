import { appHost } from '@/lib/site';
import { appFetch, scopedAppPath } from '@/lib/app-path';
import type { IDevtoolsSettings, IDevtoolsSnapshot, IServerLog } from '@/lib/hl-preview/devtools/types';

/** TCK-3008. The runtime's DevTools record of a preview slot, read and changed from the panel. */

/** The slot's record lives on the machine that opened the preview: a board of another machine's library is there. */
const devtoolsPath = (
  path: string,
  slot: string,
  machineId: string | undefined,
  query: Record<string, string> = {},
) =>
  scopedAppPath(
    `/api/platform/preview/devtools${path}?${new URLSearchParams({ slot, ...query })}`,
    machineId,
  );

const RUNTIME_ERRORS: Record<string, string> = {
  Forbidden: `Сессия ${appHost()} истекла — обновите страницу`,
  'invalid slot': `Превью открыто не через ${appHost()}: инструментам не к чему подключиться`,
};

/** The runtime's own words when they are meant for a person (the settings checks answer in Russian), ours otherwise. */
const failure = async (response: Response, fallback: string): Promise<Error> => {
  if (response.status === 404)
    return new Error('Инструменты разработчика недоступны на этой машине — нужен свежий рантайм');
  const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
  const said = typeof body?.error === 'string' ? body.error : '';
  const known = RUNTIME_ERRORS[said] ?? (/[а-яё]/i.test(said) ? said : null);
  return new Error(known ?? `${fallback} (${response.status})`);
};

export const fetchDevtools = async (
  slot: string,
  since: number,
  machineId: string | undefined,
  signal?: AbortSignal,
): Promise<IDevtoolsSnapshot> => {
  const response = await appFetch(devtoolsPath('', slot, machineId, { since: String(since) }), { signal });
  if (!response.ok) throw await failure(response, 'Не удалось получить запросы страницы');
  return (await response.json()) as IDevtoolsSnapshot;
};

export const patchDevtoolsSettings = async (
  slot: string,
  patch: Partial<IDevtoolsSettings>,
  machineId: string | undefined,
): Promise<IDevtoolsSettings> => {
  const response = await appFetch(devtoolsPath('', slot, machineId), {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!response.ok) throw await failure(response, 'Не удалось изменить настройки');
  return ((await response.json()) as { settings: IDevtoolsSettings }).settings;
};

export const clearDevtools = async (slot: string, machineId: string | undefined): Promise<void> => {
  const response = await appFetch(devtoolsPath('', slot, machineId), { method: 'DELETE' });
  if (!response.ok) throw await failure(response, 'Не удалось очистить журнал');
};

export const fetchServerLog = async (
  slot: string,
  all: boolean,
  machineId: string | undefined,
  signal?: AbortSignal,
): Promise<IServerLog> => {
  const response = await appFetch(devtoolsPath('/server-log', slot, machineId, all ? { all: '1' } : {}), {
    signal,
  });
  if (!response.ok) throw await failure(response, 'Не удалось прочитать вывод dev-сервера');
  return (await response.json()) as IServerLog;
};
