import { VaultError, type TFillFor } from '@/lib/hl-vault-client';
import { REFUSAL_TEXT, type TVaultFillOutcome, type TVaultMint } from '@/lib/hl-vault-fill';
import type { IVaultLoginResult } from '@/lib/hl-vault-request';
import { sameVaultOrigin } from '@/lib/vault/vault-origin';
import type { IVaultEntry, TVaultStatus } from '@/types/vault';

/** TCK-2708. What the page of the person does when the agent of its tab asks to log in somewhere. */

export interface IAgentLoginDeps {
  /** `<machine>/<tab>`: the grant the person gives is for this agent tab only. */
  agent: string;
  status: () => Promise<TVaultStatus>;
  entries: () => Promise<IVaultEntry[]>;
  /** The tab's browser shows this site now. */
  previewShows: (origin: string) => boolean;
  login: (origin: string, mint: TVaultMint) => Promise<TVaultFillOutcome | null>;
  mint: (id: string, purpose: TFillFor, fill: { slot: string; nonce: string }) => Promise<string>;
  /** A one-time approval of the person for this entry and agent tab. */
  approve: (id: string, agent: string) => Promise<string>;
  deny: (id: string, agent: string) => Promise<void>;
  /** The person's answer: the entry they allow, or null for «Отклонить» and no answer. */
  ask: (origin: string, entries: IVaultEntry[]) => Promise<IVaultEntry | null>;
}

class Denied extends Error {}

const result = (status: IVaultLoginResult['status'], message: string): IVaultLoginResult => ({
  status,
  message,
});

const fromOutcome = (outcome: TVaultFillOutcome | null, origin: string, login: string): IVaultLoginResult => {
  if (!outcome) return result('no-tab', `Откройте ${origin} во вкладке «Браузер» правой панели`);
  switch (outcome.kind) {
    case 'logged-in':
      return result('logged-in', `Вошёл на ${origin} как ${login}`);
    case 'still-login':
      return result(
        'not-logged-in',
        'Форма входа осталась на странице: пароль не подошёл или нужен второй шаг',
      );
    case 'unverified':
      return result('not-logged-in', 'Форма отправлена, но страница не подтвердила вход: проверьте страницу');
    case 'filled':
      return result('not-logged-in', 'Форма заполнена, но отправить её нечем: на странице нет формы');
    case 'refused':
      return outcome.reason === 'other-site' || outcome.reason === 'slot-switched'
        ? result('no-tab', `Откройте ${origin} во вкладке «Браузер»: ${REFUSAL_TEXT[outcome.reason]}`)
        : result('not-logged-in', `Не вошёл: ${REFUSAL_TEXT[outcome.reason]}`);
  }
};

export const runAgentLogin = async (origin: string, deps: IAgentLoginDeps): Promise<IVaultLoginResult> => {
  try {
    const status = await deps.status();
    if (!status.enabled) return result('unavailable', status.reason);
    const entries = (await deps.entries()).filter((entry) => sameVaultOrigin(entry.origin, origin));
    if (!entries.length) return result('no-entry', `В сейфе нет пароля для ${origin}`);
    if (!deps.previewShows(origin))
      return result('no-tab', `Откройте ${origin} во вкладке «Браузер» правой панели`);

    let used = entries[0];
    const approved = async (candidates: IVaultEntry[], fill: { slot: string; nonce: string }) => {
      const chosen = await deps.ask(origin, candidates);
      if (!chosen) {
        await deps.deny(candidates[0].id, deps.agent).catch(() => undefined);
        throw new Denied();
      }
      used = chosen;
      const approval = await deps.approve(chosen.id, deps.agent);
      return deps.mint(chosen.id, { for: 'agent', agent: deps.agent, approval }, fill);
    };
    const mint: TVaultMint = async (fill) => {
      if (entries.length > 1) return approved(entries, fill);
      try {
        return await deps.mint(entries[0].id, { for: 'agent', agent: deps.agent }, fill);
      } catch (error) {
        if (error instanceof VaultError && error.needsApproval) return approved(entries, fill);
        throw error;
      }
    };
    const outcome = await deps.login(origin, mint);
    return fromOutcome(outcome, origin, used.login);
  } catch (error) {
    if (error instanceof Denied) return result('denied', 'Человек отклонил вход');
    return result('failed', `Сейф: ${error instanceof Error ? error.message : 'не ответил'}`);
  }
};
