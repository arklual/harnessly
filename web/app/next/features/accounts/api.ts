// The requests of an agent's sign-in (Claude Code, Codex) under /api/v2/agents/<agent>/: the login the machine runs
// (POST/GET/DELETE login, POST login/code), the Codex API key (PUT key) and the sign-out (POST logout). A code or a key
// goes out in the body and is never read back.
import { getPage, sendBody, sendPage } from '@/next/core/net/http';
import { machineApi } from '@/next/core/net/machine';
import { parsePage, type MachineId, type Provider } from '@/next/protocol/v2';
import type { LoginVia } from '@/next/features/accounts/model';

const AUTH_TIMEOUT_MS = 15_000;
const base = (machine: MachineId, provider: Provider) => machineApi(machine).http(`/agents/${provider}`);

/** The mode the machine takes for a way of signing in: Codex has only the device login. */
const modeOf = (provider: Provider, via: LoginVia) => (provider === 'codex' ? 'device' : via);

export const loadLogin = (machine: MachineId, provider: Provider) =>
  getPage(`${base(machine, provider)}/login`, parsePage.login, AUTH_TIMEOUT_MS);

export const startLogin = (machine: MachineId, provider: Provider, via: LoginVia) =>
  sendBody(
    'POST',
    `${base(machine, provider)}/login`,
    { mode: modeOf(provider, via) },
    parsePage.login,
    AUTH_TIMEOUT_MS,
  );

export const cancelLogin = (machine: MachineId, provider: Provider) =>
  sendPage('DELETE', `${base(machine, provider)}/login`, parsePage.login, AUTH_TIMEOUT_MS);

export const sendLoginCode = (machine: MachineId, provider: Provider, id: string, code: string) =>
  sendBody('POST', `${base(machine, provider)}/login/code`, { id, code }, parsePage.login, AUTH_TIMEOUT_MS);

export const logoutAgent = (machine: MachineId, provider: Provider) =>
  sendPage('POST', `${base(machine, provider)}/logout`, parsePage.loginOK, AUTH_TIMEOUT_MS);

export const putAgentKey = (machine: MachineId, provider: Provider, key: string) =>
  sendBody('PUT', `${base(machine, provider)}/key`, { key }, parsePage.loginOK, AUTH_TIMEOUT_MS);
