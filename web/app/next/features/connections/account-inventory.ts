import type { IConn } from '@/next/features/connections/api';
import { MCP_STATE, type IMcpServer } from '@/next/features/connections/mcp-api';
import { CONNECTION_STATE, HUB_AUTH, type IConnectorsList } from '@/next/features/connectors/api';

export type AccountState = 'ready' | 'signin' | 'denied' | 'unreachable' | 'disabled' | 'error' | 'unknown';
export type AccountRoute =
  'runtime' | 'agent-config' | 'holder' | 'no-path' | 'waiting' | 'offline' | 'unknown';
export type AccountSource = 'native' | 'connector' | 'mcp';

export interface ConnectionAccount {
  source: AccountSource;
  id: string;
  provider: string;
  name: string;
  identity: string;
  host: string;
  state: AccountState;
  route: AccountRoute;
  holder: string;
  capabilities: readonly string[];
  toolCount?: number;
  actions?: readonly string[];
}

const host = (raw: string): string => {
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.host : '';
  } catch {
    return '';
  }
};

const stateOf = (state: string): AccountState => {
  switch (state) {
    case MCP_STATE.ok:
      return 'ready';
    case MCP_STATE.signin:
    case MCP_STATE.denied:
    case MCP_STATE.unreachable:
      return state;
    default:
      return 'unknown';
  }
};

// Runtime record IDs are namespaced by their source. Display names, hostnames and identity labels are not proof
// that two records have the same credentials. Do not use them to merge records or select an execution route.
export const accountKey = (account: Pick<ConnectionAccount, 'source' | 'id'>) =>
  `${account.source}:${account.id}`;

export const connectionAccounts = (
  native: readonly IConn[],
  mcp: readonly IMcpServer[],
  connectors: IConnectorsList | null,
): ConnectionAccount[] => [
  ...native.map((c): ConnectionAccount => ({
    source: 'native',
    id: c.id,
    provider: c.kind,
    name: c.name,
    identity: c.me?.name || c.login,
    host: host(c.baseUrl),
    state: stateOf(c.state),
    route: 'runtime',
    holder: '',
    capabilities: c.capabilities,
  })),
  ...mcp.map((s): ConnectionAccount => ({
    source: 'mcp',
    id: s.id,
    provider: s.catalogId || s.slug,
    name: s.name,
    identity: s.me,
    host: host(s.url),
    state: (s.agent ? s.agent.present : s.enabled) ? stateOf(s.state) : 'disabled',
    // A runtime-owned MCP server is exposed to agents through this machine's CLI proxy, not the browser.
    route: s.agent ? 'agent-config' : 'runtime',
    holder: '',
    capabilities: [],
    toolCount: s.tools.length,
  })),
  ...(connectors?.connections ?? []).map((c): ConnectionAccount => {
    const hub = c.hub?.managed ? c.hub : null;
    let route: AccountRoute = 'runtime';
    if (hub) {
      if (hub.auth === HUB_AUTH.noPath) route = 'no-path';
      else if (hub.waiting || !hub.machine) route = 'waiting';
      else route = hub.online ? 'holder' : 'offline';
    }
    const signin = c.next !== null || hub?.auth === HUB_AUTH.relogin || hub?.auth === HUB_AUTH.new;
    const state = signin
      ? 'signin'
      : hub?.auth === HUB_AUTH.pending || hub?.auth === HUB_AUTH.noPath
        ? 'unknown'
        : c.state === CONNECTION_STATE.ok
          ? 'ready'
          : c.state === CONNECTION_STATE.error
            ? 'error'
            : 'unknown';
    const spec = connectors?.catalog.find((spec) => spec.id === c.connector);
    return {
      source: 'connector',
      id: c.id,
      provider: c.connector,
      name: c.name,
      identity: c.account,
      host: '',
      state,
      route,
      holder: hub?.machineName ?? '',
      capabilities: [],
      toolCount: spec?.tools?.length,
      actions: spec?.actions,
    };
  }),
];

export const accountMatches = (account: ConnectionAccount, query: string): boolean => {
  const text = query.trim().toLocaleLowerCase();
  return [account.name, account.provider, account.identity, account.host].some((v) =>
    v.toLocaleLowerCase().includes(text),
  );
};
