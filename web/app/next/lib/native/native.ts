// The page's only way to a desktop shell (HRN-1896): window.harnessly, the contract of native/bridge/schema.json.
//
//   const native = await nativeShell();          // undefined in a browser
//   if (native?.has('notify.show')) await native.call('notify.show', { title, body });
//   else …the browser's own way…
//
// The page asks for a capability, never for a shell version, and keeps a way for when it is missing. The manifest
// (./manifest.ts) turns a capability off for every shell and names the oldest shell this page works with.
import { NATIVE_MANIFEST, type INativeManifest } from './manifest';
import type { NativeEvent, NativeEvents, NativeMethod, NativeMethods } from './schema.gen';

export interface INativeShellInfo {
  /** tauri. */
  kind: string;
  version: string;
  /** macos, windows, linux, ios, android. */
  os: string;
  arch: string;
}

/** What the shell puts in the page's window (native/src/bridge.js). */
interface IRawBridge {
  ready(): Promise<{
    protocol: number;
    shell: INativeShellInfo;
    methods: readonly string[];
    events: readonly string[];
  }>;
  call(method: string, params?: unknown): Promise<unknown>;
  on(event: string, cb: (payload: unknown) => void): () => void;
}

type ParamsArg<M extends NativeMethod> =
  NativeMethods[M]['params'] extends Record<string, never> ? [] : [params: NativeMethods[M]['params']];

export interface INativeShell {
  /** The protocol the shell speaks. */
  protocol: number;
  shell: INativeShellInfo;
  /** The shell is older than the manifest's minShell for its kind: the page asks the person to update it. */
  outdated: boolean;
  /** The shell can do it and the manifest has not turned it off. */
  has(name: NativeMethod | NativeEvent): boolean;
  call<M extends NativeMethod>(method: M, ...params: ParamsArg<M>): Promise<NativeMethods[M]['result']>;
  /** Follows an event; the returned function stops it. Without the event it never calls back. */
  on<E extends NativeEvent>(event: E, cb: (payload: NativeEvents[E]) => void): () => void;
}

/** -1, 0 or 1 for dotted version numbers (1.10.0 > 1.9.3); a part that is not a number counts as 0. */
export const compareVersions = (a: string, b: string): number => {
  const pa = a.split(/[.+-]/).slice(0, 3);
  const pb = b.split(/[.+-]/).slice(0, 3);
  for (let i = 0; i < 3; i++) {
    const d = (Number.parseInt(pa[i] ?? '0', 10) || 0) - (Number.parseInt(pb[i] ?? '0', 10) || 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
};

const isBridge = (v: unknown): v is IRawBridge =>
  !!v &&
  typeof (v as IRawBridge).ready === 'function' &&
  typeof (v as IRawBridge).call === 'function' &&
  typeof (v as IRawBridge).on === 'function';

/** The shell behind a bridge, as the manifest lets the page use it; undefined without a shell. */
export const connectNative = async (
  raw: unknown,
  manifest: INativeManifest = NATIVE_MANIFEST,
): Promise<INativeShell | undefined> => {
  if (!isBridge(raw)) return undefined;
  let info: Awaited<ReturnType<IRawBridge['ready']>>;
  try {
    info = await raw.ready();
  } catch {
    return undefined;
  }
  if (!info || typeof info.protocol !== 'number' || !info.shell) return undefined;
  const off = new Set<string>(manifest.disabled);
  const can = new Set([...(info.methods ?? []), ...(info.events ?? [])].filter((n) => !off.has(n)));
  const min = manifest.minShell[info.shell.kind];
  const shell: INativeShell = {
    protocol: info.protocol,
    shell: info.shell,
    outdated: !!min && compareVersions(String(info.shell.version), min) < 0,
    has: (name) => can.has(name),
    call: (method, ...params) =>
      can.has(method)
        ? (raw.call(method, params[0]) as Promise<NativeMethods[typeof method]['result']>)
        : Promise.reject(new Error(`the desktop shell cannot ${method}`)),
    on: (event, cb) =>
      can.has(event) ? raw.on(event, (p) => cb(p as NativeEvents[typeof event])) : () => {},
  };
  return Object.freeze(shell);
};

let connecting: Promise<INativeShell | undefined> | null = null;
let connected: INativeShell | undefined;

/** The desktop shell the page runs in, once per page; undefined in a browser. */
export const nativeShell = (): Promise<INativeShell | undefined> => {
  if (!connecting) {
    const raw = typeof window === 'undefined' ? undefined : (window as { harnessly?: unknown }).harnessly;
    connecting = connectNative(raw).then((s) => (connected = s));
  }
  return connecting;
};

/** The shell if nativeShell() has already answered: for a key handler that must decide at once. */
export const nativeShellNow = (): INativeShell | undefined => connected;

/** Forgets the shell (tests). */
export const resetNativeShell = () => {
  connecting = null;
  connected = undefined;
};
