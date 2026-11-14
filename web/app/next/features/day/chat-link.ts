// The agent's chat about a thing, as the feed names it: by the conversation's id, or by its address in this hub. It
// opens here, on the page (the same event a view's pane.open of chat:<id> ends in); one this page cannot open is null.
import { chatTarget } from '@/next/features/app-views/agents';
import type { IActResult } from '@/next/features/day/feed';
import type { ConvId } from '@/next/protocol/v2';
import { parseRoute, ROUTE } from '@/next/routes/routes';

const byAddress = (address: string | undefined, origin: string, here: string): ConvId | null => {
  if (address === undefined) return null;
  let url: URL;
  try {
    url = new URL(address, origin);
  } catch {
    return null;
  }
  // A chat of another hub is not one this page can open.
  if (url.origin !== origin) return null;
  // The hub's address of a machine's chat (?c=agent:<machine>:<chat>) opens here only on that machine's page.
  const named = /^agent:([^:]+):(.+)$/.exec(url.searchParams.get('c') ?? '');
  if (named) return here.startsWith(`/m/${named[1]}/`) ? chatTarget(`chat:${named[2]}`) : null;
  const route = parseRoute(url.pathname);
  return route.kind === ROUTE.chat ? chatTarget(`chat:${route.id}`) : null;
};

export const chatOf = (
  named: IActResult & { chat?: string },
  origin: string = window.location.origin,
  here?: string,
): ConvId | null => {
  const id = named.chat ?? named.run?.chat;
  if (id !== undefined) return chatTarget(`chat:${id}`);
  return byAddress(named.run?.url ?? named.url, origin, here ?? window.location.pathname);
};
