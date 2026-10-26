// The sign-in of an agent CLI on the Settings page: the login that runs on the machine (asked again while it waits for
// the person) and the API key. A code and a key live in the card's field only until the request goes out; what stays
// here is the state of the login and the last digits of a saved key.
import { useCallback, useEffect, useState } from 'react';
import {
  cancelLogin,
  deleteAgentKey,
  loadLogin,
  logoutAgent,
  putAgentKey,
  sendLoginCode,
  startLogin,
} from '@/next/features/accounts/api';
import type { LoginState } from '@/next/features/accounts/model';
import type { IAgentCredentials } from '@/next/features/settings/accounts-section';
import { t } from '@/next/i18n';
import type { AgentLogin, AgentSettings, MachineId, Provider } from '@/next/protocol/v2';

const POLL_MS = 2000;
const IDLE: LoginState = { k: 'idle' };

const loginOf = (login: AgentLogin): LoginState => {
  if (login.state === 'starting') return { k: 'starting' };
  if (login.state === 'failed') return { k: 'failed', reason: login.reason ?? t('next.login.failed') };
  if (login.state === 'waiting' && login.url)
    return { k: 'waiting', url: login.url, userCode: login.userCode, asksCode: login.asksCode };
  return IDLE;
};

/** What the card of one agent needs; `reload` re-reads the agent's settings once the sign-in changed. */
export const useAgentCredentials = (
  machine: MachineId,
  provider: Provider,
  settings: AgentSettings | null,
  reload: () => void,
): IAgentCredentials => {
  const [login, setLogin] = useState<LoginState>(IDLE);
  const [key, setKey] = useState<{ configured: boolean; tail: string | null } | null>(null);
  const signedIn = settings?.account.signedIn ?? false;
  const keyOnFile = settings?.account.method === 'key';

  const take = useCallback(
    (next: AgentLogin) => {
      const state = loginOf(next);
      setLogin((was) => {
        if (was.k !== 'idle' && state.k === 'idle') reload();
        return state;
      });
    },
    [reload],
  );

  useEffect(() => {
    if (login.k !== 'waiting' && login.k !== 'starting') return;
    let live = true;
    const timer = setInterval(() => {
      void loadLogin(machine, provider).then((res) => {
        if (live && 'ok' in res) take(res.value);
      });
    }, POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [login.k, machine, provider, take]);

  const onLogin = useCallback(async () => {
    setLogin({ k: 'starting' });
    const res = await startLogin(machine, provider);
    if (!('ok' in res)) {
      setLogin(IDLE);
      return t('next.login.startFailed');
    }
    take(res.value);
    return null;
  }, [machine, provider, take]);
  const onSubmitCode = useCallback(
    async (code: string) => {
      const res = await sendLoginCode(machine, provider, code);
      if (!('ok' in res)) return t('next.login.codeFailed');
      take(res.value);
      return null;
    },
    [machine, provider, take],
  );
  const onCancelLogin = useCallback(async () => {
    await cancelLogin(machine, provider);
    setLogin(IDLE);
  }, [machine, provider]);
  const onLogout = useCallback(async () => {
    const res = await logoutAgent(machine, provider);
    if (!('ok' in res)) return t('next.login.logoutFailed');
    setLogin(IDLE);
    reload();
    return null;
  }, [machine, provider, reload]);
  const onSaveKey = useCallback(
    async (value: string) => {
      const res = await putAgentKey(machine, provider, value);
      if (!('ok' in res)) return t('next.providers.saveFailed');
      setKey(res.value);
      reload();
      return null;
    },
    [machine, provider, reload],
  );
  const onRemoveKey = useCallback(async () => {
    const res = await deleteAgentKey(machine, provider);
    if (!('ok' in res)) return t('next.providers.removeFailed');
    setKey(res.value);
    reload();
    return null;
  }, [machine, provider, reload]);

  return {
    login: signedIn && login.k === 'idle' ? IDLE : login,
    key: key ?? { configured: keyOnFile, tail: null },
    onLogin,
    onSubmitCode,
    onCancelLogin,
    onLogout,
    onSaveKey,
    onRemoveKey,
  };
};
