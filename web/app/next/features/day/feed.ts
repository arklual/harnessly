// The feed of the day: the address an app's stage view names (`view.feed`) answers with the person's day, the page asks
// it itself with the person's cookies (no bridge, no SDK). GET {feed} is the day, GET {feed}/items/{id} one thing to do,
// POST {feed}/items/{id}/{action} what the person decided about it. Every field but the calendar is optional: a feed
// that says less draws less.

export type TItemId = string | number;

/** A link inside a line of text: to a thing to do, to a slot of the calendar, or down the page to a block. */
export interface IRichLink {
  t: string;
  item?: TItemId;
  slot?: string;
  jump?: 'pri' | 'cal';
}

export type TRichPart = string | IRichLink;

export interface IDayMaterial {
  icon?: string;
  label: string;
  meta?: string;
  url?: string;
}

export interface IDayColumn {
  title: string;
  tone?: 'good' | 'bad' | 'plan';
  lines: string[];
}

/** What the agent gathered for a meeting or an answer: shown in the card over the calendar. */
export interface IDayPrep {
  ctx?: string[];
  quote?: string;
  draft?: string;
  cols?: IDayColumn[];
  note?: { label: string; text: string };
  mats?: IDayMaterial[];
}

export const SLOT = { meet: 'meet', focus: 'focus' } as const;
export type TSlotKind = (typeof SLOT)[keyof typeof SLOT];

export interface IDaySlot {
  id?: string;
  kind: TSlotKind;
  title: string;
  short?: string;
  meta?: string;
  start: string;
  end: string;
  place?: string;
  url?: string;
  itemId?: TItemId;
  prep?: IDayPrep;
  /** A meeting the agent proposes: drawn dashed until the person says yes or no; `why` is its reason. */
  offer?: boolean;
  why?: string;
}

export const FLAG_WHO = { me: 'me', agent: 'agent' } as const;
export type TFlagWho = (typeof FLAG_WHO)[keyof typeof FLAG_WHO];

export interface IDayFlag {
  itemId?: TItemId;
  who: TFlagWho;
  /** `reply`: somebody waits for the person's answer; `promise`, `run`: a thing promised or being done. */
  kind: string;
  title: string;
  short?: string;
  tip?: string;
  meta?: string;
  due?: string;
  where?: string;
  /** `mail` for an answer waited for by mail; the host picks the rest. */
  icon?: string;
  prep?: IDayPrep;
}

export interface IDayCalendar {
  from: string;
  to: string;
  off?: boolean;
  slots?: IDaySlot[];
  flags?: IDayFlag[];
}

export interface IDayPriority {
  itemId: TItemId;
  title: string;
  due?: string;
  soon?: boolean;
  sub?: string;
  points?: string[];
  cta?: string;
  done?: boolean;
  doneAt?: string;
}

export interface IDayRow {
  time?: string;
  title: string;
  sub?: string;
  itemId?: TItemId;
}

export interface IDay {
  tz?: string;
  name?: string;
  headline?: { text?: string; itemId?: TItemId; rich?: TRichPart[] };
  digest?: { text?: string; rich?: TRichPart[] };
  tomorrow?: {
    title?: string;
    text?: string;
    rich?: TRichPart[];
    meetings?: IDayRow[];
    promises?: IDayRow[];
  };
  calendar: IDayCalendar & { days?: IDayCalendar[] };
  priorities?: IDayPriority[];
}

export const CHIP = {
  send: 'send',
  ask: 'ask',
  say: 'say',
  take: 'take',
  done: 'done',
  notMine: 'not-mine',
  open: 'open',
} as const;
export type TChipKind = (typeof CHIP)[keyof typeof CHIP];

export interface IDayChip {
  label: string;
  kind: TChipKind;
  say?: string;
  url?: string;
}

/** A piece of the thing's widget: formatted text and the small widgets that stand between its paragraphs. */
export type TDayPart =
  | { k: 'rich'; v: (['h' | 'p', string] | ['ul', string[]])[] }
  | { k: 'text'; h?: string; icon?: string; src?: string; ps?: string[]; items?: string[] }
  | { k: 'chart'; h: string; src?: string; v: [string, number, boolean?][]; note?: string }
  | { k: 'kpi'; h: string; src?: string; v: [string, string, string?][] }
  | {
      k: 'data';
      h: string;
      src?: string;
      cols: string[];
      rows: { c: string[]; hot?: boolean }[];
      note?: string;
    }
  | { k: 'doc'; title: string; meta?: string; act?: string; url?: string; body: ['h' | 'p', string][] }
  | { k: 'file'; icon?: string; name: string; meta?: string; act?: string; url?: string }
  | {
      k: 'slides';
      h: string;
      src?: string;
      url?: string;
      v: [string, 'title' | 'chart' | 'num' | 'text', boolean?][];
    }
  | {
      k: 'design';
      h: string;
      src?: string;
      url?: string;
      v: [string, 'table' | 'cards' | 'wizard', string][];
    }
  | {
      k: 'mr';
      h: string;
      src?: string;
      url?: string;
      sum?: string;
      files: [string, number, number, string?][];
      ci?: [string, 'ok' | 'fail'][];
    }
  | { k: 'review'; h: string; src?: string; items: [string, string, string, string?][] }
  | { k: 'message'; h: string; icon?: string; src?: string; from?: string; quote?: string; draft: string };

export interface IDayCard {
  itemId: TItemId;
  title: string;
  icon?: string;
  kind?: string;
  where?: string;
  whenText?: string;
  people?: string[];
  lead?: string;
  quote?: string;
  draft?: string;
  cols?: IDayColumn[];
  go?: { icon?: string; title: string; meta?: string; button?: string; url?: string; chat?: string } | null;
  parts?: TDayPart[];
  chips?: IDayChip[];
}

export const ACTION = { take: 'take', ask: 'ask', send: 'send', feedback: 'feedback' } as const;
export type TFeedAction = (typeof ACTION)[keyof typeof ACTION];

/** What an action answers: the agent's chat about the thing, by its id in the hub or by its address. */
export interface IActResult {
  chat?: string;
  url?: string;
  run?: { chat?: string; url?: string };
}

export const FEED_STATUS = { login: 401, forbidden: 403 } as const;

export class FeedError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'FeedError';
    this.status = status;
  }
}

export const isLogin = (error: unknown): boolean =>
  error instanceof FeedError && error.status === FEED_STATUS.login;

const base = (feed: string) => feed.replace(/\/+$/, '');

const call = async <T>(url: string, init?: RequestInit): Promise<T> => {
  const res = await fetch(url, { credentials: 'include', ...init });
  const text = await res.text();
  if (!res.ok) throw new FeedError(res.status, text.slice(0, 200) || res.statusText);
  return (text === '' ? {} : JSON.parse(text)) as T;
};

export const loadDay = (feed: string): Promise<IDay> => call<IDay>(feed);

export const loadCard = (feed: string, id: TItemId): Promise<IDayCard> =>
  call<IDayCard>(`${base(feed)}/items/${encodeURIComponent(String(id))}`);

export const actOnItem = (
  feed: string,
  id: TItemId,
  action: TFeedAction,
  body: Record<string, string> = {},
): Promise<IActResult> =>
  call<IActResult>(`${base(feed)}/items/${encodeURIComponent(String(id))}/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'harnessly' },
    body: JSON.stringify(body),
  });

/** The sign-in of the feed's own site, in a window of its own: the page loads the day again when it closes. */
export const loginUrl = (feed: string): string => `${new URL(feed).origin}/auth/login?popup=1`;

/** An address the feed gave, kept only when it is a web one: nothing else is opened or linked. */
export const webUrl = (url: string | undefined): string | undefined => {
  if (url === undefined) return undefined;
  try {
    const { protocol } = new URL(url);
    return protocol === 'https:' || protocol === 'http:' ? url : undefined;
  } catch {
    return undefined;
  }
};

export const sameItem = (a: TItemId | undefined, b: TItemId | undefined): boolean =>
  a !== undefined && b !== undefined && String(a) === String(b);
