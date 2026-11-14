// The agent of the window (HRN-1381, cmd/runtime/routes_uiagent.go): a request in words answered at once by a quick
// model, with no chat. The page tells it the places it can open; the machine adds its catalog of settings. The answer
// is a stream: at most one action first (go to a place, or a change the person confirms), then the words.
import { deviceId } from '@/next/core/device';
import { platformPath, runtimePath } from '@/next/core/net/machine';
import { pageSettings, sectionWords } from '@/next/features/search/page-settings';
import { t } from '@/next/i18n';
import { DEVICE_HEADER, type MachineId } from '@/next/protocol/v2';
import { ROUTE, SETTINGS_SECTIONS, type SettingsSection, type TRoute } from '@/next/routes/routes';

export interface IUIPlace {
  id: string;
  title: string;
  words?: string;
}

/** The screens besides Settings, by the place id the agent names. */
const SCREENS = {
  home: { kind: ROUTE.home },
  designly: { kind: ROUTE.designly },
  apps: { kind: ROUTE.apps },
  review: { kind: ROUTE.review },
  stats: { kind: ROUTE.stats },
  efficiency: { kind: ROUTE.efficiency },
  manage: { kind: ROUTE.manage },
  learn: { kind: ROUTE.learn },
  help: { kind: ROUTE.help, section: null, page: null },
} as const satisfies Record<string, TRoute>;
type TScreen = keyof typeof SCREENS;

const isScreen = (id: string): id is TScreen => id in SCREENS;
const isSection = (id: string): id is SettingsSection =>
  (SETTINGS_SECTIONS as readonly string[]).includes(id);

/** The places of the window, short: what the model is shown to find where a thing is. */
export const uiPlaces = (hidden: readonly SettingsSection[] = []): IUIPlace[] => [
  ...(Object.keys(SCREENS) as TScreen[]).map((id) => ({ id, title: t(`next.uiAgent.place.${id}`) })),
  ...SETTINGS_SECTIONS.filter((section) => !hidden.includes(section)).map((section) => ({
    id: `settings/${section}`,
    title: `${t('next.uiAgent.settings')} → ${t(`next.settings.section.${section}`)}`,
    words: sectionWords(section),
  })),
  ...pageSettings()
    .filter((setting) => !hidden.includes(setting.section))
    .map((setting) => ({
      id: `settings/${setting.section}#${setting.id}`,
      title: `${t(`next.settings.section.${setting.section}`)} → ${setting.title}`,
      words: setting.words,
    })),
];

/** Where a place the agent named leads; null for one the page does not know. */
export const routeOfPlace = (place: string): TRoute | null => {
  if (isScreen(place)) return SCREENS[place];
  const m = /^settings\/([a-z]+)(?:#.*)?$/.exec(place);
  if (m && isSection(m[1])) return { kind: ROUTE.settings, section: m[1] };
  return null;
};

export const UI_EVENT = {
  go: 'go',
  confirm: 'confirm',
  delta: 'delta',
  done: 'done',
  error: 'error',
} as const;

export type TUIEvent =
  | { type: typeof UI_EVENT.go; place: string; label: string }
  /** A change the person confirms; made with PUT settings-catalog/{key}. */
  | { type: typeof UI_EVENT.confirm; key: string; value: string; label: string; title: string; was: string }
  | { type: typeof UI_EVENT.delta; text: string }
  | { type: typeof UI_EVENT.done; text: string }
  /** `code` is the machine's reason ('no-model' when no model can answer), `message` its words ('' for none). */
  | { type: typeof UI_EVENT.error; code: string; message: string };

export const UI_NO_MODEL = 'no-model';

const s = (v: unknown): string => (typeof v === 'string' ? v : '');

const eventOf = (name: string, data: string): TUIEvent | null => {
  let o: Record<string, unknown>;
  try {
    const doc: unknown = JSON.parse(data);
    if (typeof doc !== 'object' || doc === null) return null;
    o = doc as Record<string, unknown>;
  } catch {
    return null;
  }
  if (name === 'action' && o.kind === 'go')
    return { type: UI_EVENT.go, place: s(o.place), label: s(o.label) };
  if (name === 'action' && o.kind === 'confirm')
    return {
      type: UI_EVENT.confirm,
      key: s(o.key),
      value: s(o.value),
      label: s(o.label),
      title: s(o.title),
      was: s(o.was),
    };
  if (name === UI_EVENT.delta) return { type: UI_EVENT.delta, text: s(o.text) };
  if (name === UI_EVENT.done) return { type: UI_EVENT.done, text: s(o.text) };
  if (name === UI_EVENT.error)
    return { type: UI_EVENT.error, code: s(o.error) || 'failed', message: s(o.message) };
  return null;
};

/** Splits what came so far into whole events and what is left. */
export const readUIFrames = (buffer: string): { events: TUIEvent[]; rest: string } => {
  const frames = buffer.split(/\r?\n\r?\n/);
  const rest = frames.pop() ?? '';
  const events = frames.flatMap((frame) => {
    const lines = frame.split(/\r?\n/);
    const name =
      lines
        .find((line) => line.startsWith('event:'))
        ?.slice(6)
        .trim() ?? '';
    const data = lines
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .join('');
    return eventOf(name, data) ?? [];
  });
  return { events, rest };
};

const failed = (code: string, message = ''): TUIEvent => ({ type: UI_EVENT.error, code, message });

/** Asks the agent; every outcome but the caller's own abort ends in done or error. */
export const askUIAgent = async (
  machine: MachineId,
  query: string,
  page: string,
  places: readonly IUIPlace[],
  signal: AbortSignal,
  onEvent: (event: TUIEvent) => void,
): Promise<void> => {
  let res: Response;
  try {
    res = await fetch(runtimePath(platformPath('/ui-agent'), machine), {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        [DEVICE_HEADER]: deviceId(),
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({ query, page, places }),
      signal,
    });
  } catch {
    if (!signal.aborted) onEvent(failed('network'));
    return;
  }
  if (!(res.headers.get('Content-Type') ?? '').includes('text/event-stream') || !res.body) {
    const doc: unknown = await res.json().catch(() => null);
    if (signal.aborted) return;
    const o = typeof doc === 'object' && doc !== null ? (doc as Record<string, unknown>) : {};
    onEvent(failed(s(o.error) || 'failed', s(o.message)));
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  let ended = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const parsed = readUIFrames(rest + decoder.decode(value, { stream: true }));
      rest = parsed.rest;
      for (const event of parsed.events) {
        if (event.type === UI_EVENT.done || event.type === UI_EVENT.error) ended = true;
        onEvent(event);
      }
    }
  } catch {
    if (!signal.aborted) onEvent(failed('interrupted'));
    return;
  }
  if (!ended && !signal.aborted) onEvent(failed('interrupted'));
};
