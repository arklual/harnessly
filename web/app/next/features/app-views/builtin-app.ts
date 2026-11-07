// The SDK of a builtin app (HRN-808): an app of the host's own (Sinopia) runs in the host's page, not in a frame, and
// reaches the host only through this — the bridge's own methods, rights and checks, called in the same process. Its
// manifest (internal/apps/builtin/<app>/harnessly/app.json, read here from surface.gen.ts) names its rights, and a
// method it has no right to is refused the same way a frame's is.
import {
  AppBridge,
  type IBridgeHandlers,
  type IBridgeLogEntry,
  type IViewContext,
} from '@/next/features/app-views/bridge';
import { BUILTIN_APPS } from '@/next/features/app-views/surface.gen';

export type TBuiltinApp = (typeof BUILTIN_APPS)[number]['id'];

/** What a builtin app gets: the SDK's calls it uses, by the SDK's names (hl.chat.send, hl.ui.toast…). */
export interface IBuiltinHl {
  readonly app: TBuiltinApp;
  chat: { send: (text: string) => Promise<void> };
  ui: { toast: (text: string) => Promise<void>; confirm: (text: string) => Promise<boolean> };
  notify: (text: string) => Promise<void>;
  /** Any method of the bridge by its wire name, for what the shorthands above do not cover. */
  call: (method: string, params?: Record<string, unknown>) => Promise<unknown>;
  /** The host's side changed (the chat the app is shown with, the theme). */
  setContext: (next: Partial<IViewContext>) => void;
}

export interface IBuiltinOptions {
  /** The work behind the methods: the host's own, as for a frame. */
  handlers: IBridgeHandlers;
  hostVersion?: string;
  context?: Partial<IViewContext>;
  onCall?: (entry: IBridgeLogEntry) => void;
}

/** Connects a builtin app to the host in the page's own process. */
export const connectBuiltin = (id: TBuiltinApp, opts: IBuiltinOptions): IBuiltinHl => {
  const manifest = BUILTIN_APPS.find((a) => a.id === id);
  if (manifest === undefined) throw new Error(`${id} is not an app of the host's own`);
  let context: IViewContext = {
    app: { id: manifest.id, version: manifest.version },
    target: 'app',
    view: 'main',
    theme: { mode: 'light', tokens: {} },
    locale: 'en',
    chat: null,
    user: null,
    ...opts.context,
  };
  const bridge = new AppBridge({
    frame: () => null,
    origin: 'builtin',
    app: {
      id: manifest.id,
      version: manifest.version,
      permissions: manifest.permissions,
      targets: manifest.targets,
    },
    context,
    handlers: opts.handlers,
    hostVersion: opts.hostVersion ?? '',
    onCall: opts.onCall,
    inProcess: true,
  });
  const call = (method: string, params: Record<string, unknown> = {}) => bridge.call(method, params);
  return {
    app: manifest.id,
    chat: {
      send: async (text) => {
        await call('ui/message', { role: 'user', content: [{ type: 'text', text }] });
      },
    },
    ui: {
      toast: async (text) => {
        await call('harnessly/ui.toast', { text });
      },
      confirm: async (text) => {
        const got = (await call('harnessly/ui.confirm', { text })) as { ok?: boolean } | undefined;
        return got?.ok === true;
      },
    },
    notify: async (text) => {
      await call('harnessly/notify', { text });
    },
    call,
    setContext: (next) => {
      context = { ...context, ...next };
      bridge.setContext(context);
    },
  };
};
