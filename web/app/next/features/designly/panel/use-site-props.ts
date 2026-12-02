// Board state (its `tk:tweaks`) is each viewer's own: a change goes on the page at once and is kept in this browser
// for this person, project and page — nobody else's preview moves, nothing is written for everybody (GitHub #258).
// The values an agent kept with `harnessly design props` (meta/props.json) are where every viewer starts.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MachineId } from '@/next/protocol/v2';
import type { ITweak, TTweakValue } from '@/next/features/designly/page-bridge';
import { fetchSiteProps, type TSiteProps } from '@/next/features/designly/panel/api';
import { tweakChanged } from '@/next/features/designly/tweaks';
import { personKey, useMe } from '@/next/stores/me';

const POLL_MS = 5000;
const NONE: Record<string, TTweakValue> = {};

/** A value the board's setting takes: one of its options, else of its kind. */
const fits = (c: ITweak, v: TTweakValue) => {
  if (c.options.length > 0) return c.options.some((o) => o.value === v);
  if (c.editor === 'boolean') return typeof v === 'boolean';
  if (c.editor === 'number') return typeof v === 'number';
  return typeof v === typeof (c.value ?? c.def ?? v);
};

/** What a board's settings are away from the board's own: the values kept for everybody. */
export const keptValues = (controls: readonly ITweak[]): Record<string, TTweakValue> => {
  const out: Record<string, TTweakValue> = {};
  for (const c of controls) if (tweakChanged(c) && c.value !== null) out[c.name] = c.value;
  return out;
};

/** The changes to send the page so it stands as kept: the kept values it does not stand at yet. */
export const toApply = (controls: readonly ITweak[], kept: Record<string, TTweakValue> | undefined) => {
  const out: { name: string; value: TTweakValue }[] = [];
  for (const c of controls) {
    const want = kept && Object.hasOwn(kept, c.name) ? kept[c.name] : c.def;
    if (want === null || want === undefined || want === c.value || !fits(c, want)) continue;
    out.push({ name: c.name, value: want });
  }
  return out;
};

/** Where this viewer's choices for a page are kept in the browser. */
export const personalKey = (person: string, machine: string, project: string, board: string) =>
  `hx-design-state:${JSON.stringify([person, machine, project, board])}`;

const readPersonal = (key: string): Record<string, TTweakValue> => {
  try {
    const raw = window.localStorage.getItem(key);
    const v: unknown = raw ? JSON.parse(raw) : null;
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return {};
    const out: Record<string, TTweakValue> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>))
      if (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean') out[k] = x;
    return out;
  } catch {
    return {};
  }
};

const writePersonal = (key: string, values: Record<string, TTweakValue>) => {
  try {
    if (Object.keys(values).length === 0) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(values));
  } catch {
    // A browser that keeps nothing: the choice lasts until the page is left.
  }
};

export interface ISiteProps {
  change: (name: string, value: TTweakValue) => void;
  reset: () => void;
}

export const useSiteProps = (
  machine: MachineId,
  project: string,
  board: string | null,
  /** The settings the page offers now; null while it has not said them. */
  controls: readonly ITweak[] | null,
  send: (name: string, value: TTweakValue) => void,
): ISiteProps => {
  const me = useMe();
  const person = me.k === 'ready' ? personKey(me.me) : '';
  const key = board === null ? null : personalKey(person, machine, project, board);
  const [props, setProps] = useState<TSiteProps | null>(null);
  const [personal, setPersonal] = useState<{ key: string | null; values: Record<string, TTweakValue> }>(
    () => ({
      key,
      values: key === null ? {} : readPersonal(key),
    }),
  );
  if (personal.key !== key) setPersonal({ key, values: key === null ? {} : readPersonal(key) });
  const mine = personal.key === key ? personal.values : NONE;

  useEffect(() => {
    const now = new AbortController();
    const read = () => fetchSiteProps(machine, project, now.signal).then(setProps, () => undefined);
    void read();
    const timer = setInterval(() => {
      if (!document.hidden) void read();
    }, POLL_MS);
    return () => {
      now.abort();
      clearInterval(timer);
    };
  }, [machine, project]);

  // What the page should stand at goes on it once per what the page said (a page that refuses a value is not pressed).
  const sent = useRef(new Set<string>());
  const latestSend = useRef(send);
  useEffect(() => {
    latestSend.current = send;
  });
  const offered = controls !== null;
  useEffect(() => {
    sent.current.clear();
  }, [machine, project, board, offered, person]);
  useEffect(() => {
    if (controls === null || board === null) return;
    const shared = props?.[board];
    // Nothing kept for a board nobody touched: the page stays as it is drawn (and as an agent's command left it).
    if (shared === undefined && Object.keys(mine).length === 0) return;
    for (const { name, value } of toApply(controls, { ...(shared ?? {}), ...mine })) {
      const k = `${board}|${name}|${JSON.stringify(value)}`;
      if (sent.current.has(k)) continue;
      sent.current.add(k);
      latestSend.current(name, value);
    }
  }, [props, controls, board, mine]);

  const keep = useCallback(
    (values: Record<string, TTweakValue>) => {
      if (key === null) return;
      writePersonal(key, values);
      setPersonal({ key, values });
    },
    [key],
  );

  return {
    change: (name, value) => {
      send(name, value);
      if (board === null) return;
      sent.current.add(`${board}|${name}|${JSON.stringify(value)}`);
      keep({ ...mine, [name]: value });
    },
    reset: () => {
      keep({});
      if (controls === null || board === null) return;
      const shared = props?.[board] ?? {};
      for (const c of controls) {
        const want = Object.hasOwn(shared, c.name) ? shared[c.name] : c.def;
        if (want !== null && want !== undefined && want !== c.value) send(c.name, want);
      }
    },
  };
};
