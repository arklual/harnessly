// The requests of an agent's sign-in (Claude Code, Codex): the login that runs on the machine
// (POST/DELETE /api/v2/agent-auth/<agent>/login, POST .../login/code, POST .../logout) and the API key
// (PUT/DELETE .../key). A code or a key goes out in the body and is never read back: the answers carry only the state
// of the login and, for a key, «configured» and the last digits.
import { getPage, sendBody, sendPage } from '@/next/core/net/http';
import { machineApi } from '@/next/core/net/machine';
import { parsePage, readAgentLogin, type MachineId, type Provider } from '@/next/protocol/v2';

const AUTH_TIMEOUT_MS = 15_000;
const base = (machine: MachineId, provider: Provider) => machineApi(machine).http(`/agent-auth/${provider}`);

export const loadLogin = (machine: MachineId, provider: Provider) =>
  getPage(`${base(machine, provider)}/login`, readAgentLogin, AUTH_TIMEOUT_MS);

export const startLogin = (machine: MachineId, provider: Provider) =>
  sendPage('POST', `${base(machine, provider)}/login`, readAgentLogin, AUTH_TIMEOUT_MS);

export const cancelLogin = (machine: MachineId, provider: Provider) =>
  sendPage('DELETE', `${base(machine, provider)}/login`, readAgentLogin, AUTH_TIMEOUT_MS);

export const sendLoginCode = (machine: MachineId, provider: Provider, code: string) =>
  sendBody('POST', `${base(machine, provider)}/login/code`, { code }, readAgentLogin, AUTH_TIMEOUT_MS);

export const logoutAgent = (machine: MachineId, provider: Provider) =>
  sendPage('POST', `${base(machine, provider)}/logout`, readAgentLogin, AUTH_TIMEOUT_MS);

export const putAgentKey = (machine: MachineId, provider: Provider, key: string) =>
  sendBody('PUT', `${base(machine, provider)}/key`, { key }, parsePage.profileKey, AUTH_TIMEOUT_MS);

export const deleteAgentKey = (machine: MachineId, provider: Provider) =>
  sendPage('DELETE', `${base(machine, provider)}/key`, parsePage.profileKey, AUTH_TIMEOUT_MS);
