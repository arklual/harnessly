// A link that leaves the page (copied, shared, pushed, mailed) never names a machine (/m/<id>): the person who follows
// it may not open that machine, and the thing lives in the hub anyway. It goes to the hub's workspace (/agents), which
// finds the machine by itself; a chat, which lives on one machine, keeps it in the hub's form ?c=agent:<machine>:<chat>.
import { appConfig } from '@/platform/config';

const MACHINE_BASE = /^\/m\/([^/]+)\/?$/;

/** The machine the page is served under on the hub, or null for the workspace and a standalone runtime. */
export const pageMachine = (basePath: string = appConfig().basePath): string | null =>
  MACHINE_BASE.exec(basePath)?.[1] ?? null;

/** The full address of a path of the page (`/designly/x`, `/apps/y`) for a reader. */
export const hubAddress = (path: string): string => {
  const { basePath, hubUrl } = appConfig();
  const machineBound = pageMachine(basePath) !== null;
  const base = machineBound ? '/agents' : basePath;
  return new URL(base.replace(/\/+$/, '') + path, machineBound && hubUrl ? hubUrl : window.location.origin)
    .href;
};

/** The full address of a chat for a reader. */
export const hubChatAddress = (chatPath: string, chatId: string): string => {
  const { basePath, hubUrl } = appConfig();
  const machine = pageMachine(basePath);
  if (machine === null) return new URL(basePath.replace(/\/+$/, '') + chatPath, window.location.origin).href;
  return `${hubUrl ?? window.location.origin}/agents/?c=${encodeURIComponent(`agent:${machine}:${chatId}`)}`;
};
