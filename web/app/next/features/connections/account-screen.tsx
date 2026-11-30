import { useState, type ReactNode } from 'react';
import {
  accountKey,
  accountMatches,
  type AccountSource,
  type ConnectionAccount,
} from '@/next/features/connections/account-inventory';
import ProductGlyph, { McpGlyph } from '@/next/features/connections/glyphs';
import { kindName } from '@/next/features/connections/model';
import { SetButton } from '@/next/features/settings/rows';
import { t } from '@/next/i18n';
import Icon from '@/next/ui/icon';
import LoadFailed from '@/next/ui/load-failed';
import { Delayed, Skeleton } from '@/next/ui/skeleton';
import '@/next/styles/connection-accounts.css';

export interface AccountLoadProblem {
  source: AccountSource;
  reason: string;
  retry: () => void;
}

interface IAccountScreenProps {
  accounts: readonly ConnectionAccount[];
  pending: boolean;
  problems: readonly AccountLoadProblem[];
  hasStart: boolean;
  serviceOpen: boolean;
  onConnect: () => void;
  catalog: ReactNode;
  waiting: ReactNode;
  manage: (account: ConnectionAccount) => ReactNode;
}

const label = (key: string) => t(`next.connections.accounts.${key}`);

const AccountGlyph = ({ account }: { account: ConnectionAccount }) =>
  account.source === 'native' ? (
    <ProductGlyph kind={account.provider} />
  ) : (
    <McpGlyph id={account.provider} name={account.name} />
  );

const Status = ({ account }: { account: ConnectionAccount }) => {
  const blocked = account.route === 'no-path' || account.route === 'waiting' || account.route === 'offline';
  const showRoute = blocked && (account.state === 'ready' || account.state === 'unknown');
  return (
    <span className="hx-acct-status" data-state={showRoute ? 'blocked' : account.state}>
      {label(showRoute ? `route.${account.route}` : `state.${account.state}`)}
    </span>
  );
};

const capabilityLabel = (capability: string): string => {
  const key = `capability.${capability}`;
  const text = label(key);
  return text === `next.connections.accounts.${key}` ? capability : text;
};

const providerOf = (account: ConnectionAccount) =>
  account.source === 'native' ? kindName(account.provider) : label(`source.${account.source}`);

const Details = ({
  account,
  manage,
}: Pick<IAccountScreenProps, 'manage'> & { account: ConnectionAccount }) => (
  <>
    <header className="hx-acct-detail__head">
      <AccountGlyph account={account} />
      <div>
        <h3>{account.name}</h3>
        <span>
          {providerOf(account)}
          {account.host && ` · ${account.host}`}
        </span>
      </div>
      <Status account={account} />
    </header>
    <dl className="hx-acct-facts">
      <div>
        <dt>{label('identity')}</dt>
        <dd>{account.identity || label('notReported')}</dd>
      </div>
      <div>
        <dt>{label('route')}</dt>
        <dd>{[label(`route.${account.route}`), account.holder].filter(Boolean).join(' · ')}</dd>
      </div>
      <div>
        <dt>{label('capabilities')}</dt>
        <dd>
          {account.capabilities.length > 0
            ? account.capabilities.map(capabilityLabel).join(', ')
            : account.toolCount
              ? t('next.connections.accounts.tools', { count: account.toolCount })
              : !account.actions?.length && label('notReported')}
          {!!account.actions?.length && (
            <ul className="hx-acct-actions">
              {account.actions.map((action, index) => (
                <li key={`${index}:${action}`}>{action}</li>
              ))}
            </ul>
          )}
        </dd>
      </div>
      <div>
        <dt>{label('grants')}</dt>
        <dd>{label('grantsNote')}</dd>
      </div>
    </dl>
    {manage(account)}
  </>
);

const AccountScreen = ({
  accounts,
  pending,
  problems,
  hasStart,
  serviceOpen,
  onConnect,
  catalog,
  waiting,
  manage,
}: IAccountScreenProps) => {
  const [catalogOpen, setCatalogOpen] = useState(hasStart);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const visible = accounts.filter((account) => accountMatches(account, query));
  const explicit = visible.find((account) => accountKey(account) === picked);
  const active = explicit ?? visible[0];
  return (
    <section className="hx-acct" aria-label={label('title')}>
      {!serviceOpen && (
        <header className="hx-acct-head">
          <nav className="hx-acct-switch" aria-label={label('title')}>
            <button type="button" aria-pressed={!catalogOpen} onClick={() => setCatalogOpen(false)}>
              {label('mine')}
            </button>
            <button type="button" aria-pressed={catalogOpen} onClick={() => setCatalogOpen(true)}>
              {label('catalog')}
            </button>
          </nav>
          <SetButton tone="primary" icon="sparkles" onClick={onConnect}>
            {label('connect')}
          </SetButton>
        </header>
      )}
      <div hidden={!catalogOpen && !serviceOpen}>{catalog}</div>
      <div hidden={catalogOpen || serviceOpen}>
        {problems.map(({ source, reason, retry }) => (
          <LoadFailed
            key={source}
            title={t('next.connections.accounts.failed', { source: label(`source.${source}`) })}
            reason={reason}
            onRetry={retry}
          />
        ))}
        <div className="hx-acct-grid" data-picked={explicit !== undefined || undefined}>
          <div className="hx-acct-list">
            <label className="hx-acct-search">
              <Icon name="search" size="sm" />
              <input
                type="search"
                aria-label={label('search')}
                placeholder={label('search')}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPicked(null);
                }}
              />
            </label>
            {visible.map((account) => (
              <button
                type="button"
                className="hx-acct-row"
                key={accountKey(account)}
                aria-current={account === active || undefined}
                onClick={() => setPicked(accountKey(account))}
              >
                <AccountGlyph account={account} />
                <span className="hx-acct-row__text">
                  <strong>{account.name}</strong>
                  <small>
                    {[providerOf(account), account.identity, account.host].filter(Boolean).join(' · ')}
                  </small>
                </span>
                <Status account={account} />
                <Icon name="chevron-right" size="sm" />
              </button>
            ))}
            {pending && (
              <Delayed>
                <Skeleton className="hx-conn-sk__row" />
              </Delayed>
            )}
            {!pending && visible.length === 0 && (accounts.length > 0 || problems.length === 0) && (
              <p className="hx-acct-empty">{label(accounts.length > 0 ? 'noMatches' : 'empty')}</p>
            )}
          </div>
          {active && (
            <div className="hx-acct-detail">
              <button className="hx-svc__back hx-acct-back" type="button" onClick={() => setPicked(null)}>
                <Icon name="chevron-left" size="sm" />
                {label('mine')}
              </button>
              <Details key={accountKey(active)} account={active} manage={manage} />
            </div>
          )}
        </div>
        {waiting}
      </div>
    </section>
  );
};

export default AccountScreen;
