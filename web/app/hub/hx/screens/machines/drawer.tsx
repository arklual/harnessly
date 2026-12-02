// The machine card: what is going on with it, its load over a day, its resources, who may start chats, and the actions.
import { type CSSProperties, useState } from 'react';

import { useNow } from '../../../lib/hooks';
import { useOrg } from '../../../org/context';
import type { OrgMachine } from '../../../org/api/machines';
import { LoadRow } from '../../charts/spark';
import { Btn, Drawer, Icon } from '../../ui';
import { AcceptMachine } from './accept';
import { AccessSection } from './access';
import { BuilderSection } from './builder';
import { cardSub, cleanName, statusOf } from './calc';
import { MachineDialogs } from './dialogs';
import { DebugLog, DebugPanel } from './debug';
import { type OpenMachine, useOpenMachine } from './open';
import { AgentSignIn } from './login';
import { ErrorRow } from './parts';
import { ResourcesSection } from './resources';
import type { DrawerState } from './url';
import { useMachineCard } from './use-machines';

const NEEDS: Record<string, string> = {
  org_admin: 'Может поменять: админ организации',
  tenant_admin: 'Может поменять: админ тенанта',
  team_lead: 'Может поменять: лид команды',
};

const CARD = 't-card viz-card dash-tile hd-card';
const AGENT_NAME = { claude: 'Claude Code', codex: 'Codex' } as const;
const START_CMD = 'harnessly agent start --autostart';

const Skeleton = () => (
  <div className="mx-skel-card" role="status" aria-label="Загрузка">
    {[0, 1, 2, 3].map((i) => (
      <span key={i} className="mx-skel" />
    ))}
  </div>
);

export const MachineDrawer = ({
  id,
  open,
  hint,
  mlUrl,
  url,
  opener,
  onChanged,
  onRemoved,
}: {
  /** The list's opener, so that a refusal met in the list is answered in the card. */
  opener?: OpenMachine;
  id: string;
  open: boolean;
  /** The machine as the list knows it: the head is drawn from it before the card has loaded. */
  hint: OrgMachine | null;
  mlUrl: string | null;
  url: Pick<DrawerState, 'tab' | 'dlg' | 'close' | 'setTab' | 'setDlg'>;
  onChanged: (m: OrgMachine) => void;
  /** The machine was taken away: the list is read again and the card closes. */
  onRemoved: () => void;
}) => {
  const card = useMachineCard(id, onChanged);
  const own = useOpenMachine();
  const ws = opener ?? own;
  const [renaming, setRenaming] = useState<string | null>(null);
  const { api, scope } = useOrg();
  const [copied, setCopied] = useState(false);
  const [reapply, setReapply] = useState<'idle' | 'busy' | 'sent' | 'fail'>('idle');
  const now = useNow(30_000, open);
  const d = card.detail;
  const m = d?.machine ?? hint;
  const busy = d?.machine.busy ?? null;
  const disabled = d?.machine.state === 'disabled';
  const st = d && m ? statusOf(m, busy?.kind ?? null, card.done, now) : null;
  const locked = busy != null || disabled === true;
  const canRestart = m != null && m.canManage && m.state !== 'offline' && busy == null;

  const apply = (to: { cores: number; ramGb: number; diskGb: number }) => {
    url.setTab(null);
    void card.resize(to);
  };
  const saveAccess = async (change: Parameters<typeof card.saveAccess>[0]) => {
    const ok = await card.saveAccess(change);
    if (ok) url.setTab(null);
    return ok;
  };

  const saveName = async () => {
    const name = cleanName(renaming ?? '');
    if (name === null) return;
    if (name === m?.name) return setRenaming(null);
    if (await card.rename(name)) setRenaming(null);
  };

  const body = () => {
    if (card.loadError && !d) {
      return <ErrorRow text="Не удалось загрузить машину" onRetry={card.reload} />;
    }
    if (!d || !m || !st) return <Skeleton />;
    const off = m.state === 'offline' || m.state === 'disabled';
    // The hub knows only whether the machine answers: before that it is at the first step, after it all are done.
    const setup = d.setup ?? null;
    const needsTrust = !off && setup?.runtime === 'needs_trust';
    const preparing = !off && !needsTrust && setup?.env != null && setup.env.applied < setup.env.total;
    const copyCmd = () => {
      void navigator.clipboard?.writeText(START_CMD).then(
        () => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 2000);
        },
        () => undefined,
      );
    };
    const applyAgain = () => {
      setReapply('busy');
      api
        .meRun({ mode: 'update', machineId: m.id }, scope.kind === 'tenant' ? scope.tenant.slug : undefined)
        .then(
          () => {
            setReapply('sent');
            window.setTimeout(() => card.reload(), 4000);
          },
          () => setReapply('fail'),
        );
    };
    const pill =
      st.st === 'busy'
        ? { cls: 'info', label: st.label }
        : st.st === 'on'
          ? m.runnerOutdated
            ? { cls: 'warn', label: 'Нужно обновить' }
            : needsTrust
              ? { cls: 'warn', label: 'Ждёт подтверждения' }
              : { cls: 'ok', label: 'Готова' }
          : { cls: st.st === 'off' ? 'bad' : '', label: st.label };
    const fix =
      st.st === 'busy' ? (
        <div className="fixbox ok">
          <div className="row sp">
            <div>
              <b>{st.label}</b>
              <div className="mut sm">{st.hint}</div>
            </div>
            {busy?.kind === 'drain' && (
              <button type="button" className="md-link hd-link" onClick={() => void card.cancelRestart()}>
                Отменить
              </button>
            )}
          </div>
        </div>
      ) : disabled ? (
        <div className="fixbox">
          <b>{st.label}</b>
          <div className="mut sm" style={{ margin: '6px 0 10px' }}>
            {st.hint}
          </div>
          <Btn variant="primary" size="sm" icon="play" onClick={() => void card.enable()}>
            Подключить обратно
          </Btn>
        </div>
      ) : m.state === 'offline' ? (
        <div className="fixbox bad">
          <b>{st.label}</b>
          <div className="mut sm" style={{ marginTop: 6 }}>
            {st.hint}. Проверьте сеть или запустите агента на узле:
          </div>
          <div className="row" style={{ margin: '8px 0 10px', gap: 8 }}>
            <code className="hd-code" style={{ flex: 1, overflowX: 'auto', whiteSpace: 'nowrap' }}>
              {START_CMD}
            </code>
            <Btn variant="ghost" size="sm" icon="copy" onClick={copyCmd}>
              {copied ? 'Скопировано' : 'Копировать'}
            </Btn>
          </div>
          <Btn variant="primary" size="sm" icon="refresh-cw" onClick={() => card.reload()}>
            Проверить снова
          </Btn>
        </div>
      ) : needsTrust ? (
        <div className="fixbox">
          <b>Узел ждёт подтверждения</b>
          <div className="mut sm" style={{ margin: '6px 0 10px' }}>
            {m.canAdmin
              ? 'Подтвердите, что узел ваш — после этого на нём смогут работать агенты.'
              : 'Подтвердить узел может администратор пространства.'}
          </div>
          {m.canAdmin && (
            <Btn
              variant="primary"
              size="sm"
              icon="shield-check"
              busy={ws.busyId === m.id}
              onClick={() => void ws.trust(m.id).then(() => card.reload())}
            >
              Подтвердить узел
            </Btn>
          )}
        </div>
      ) : preparing && setup?.env ? (
        <div className="fixbox">
          <b>Синхронизация окружения</b>
          <div className="mut sm" style={{ marginTop: 6 }}>
            Применено {setup.env.applied} из {setup.env.total}.
          </div>
        </div>
      ) : m.runnerOutdated ? (
        <div className="fixbox">
          <b>Раннер устарел: {m.runnerVersion}</b>
          <div className="mut sm" style={{ margin: '6px 0 10px' }}>
            Обновится при мягком перезапуске раннера.
          </div>
          <Btn
            variant="primary"
            size="sm"
            icon="download"
            aria-disabled={!canRestart}
            title={!m.canManage ? NEEDS.team_lead : undefined}
            onClick={() => canRestart && url.setDlg('restart')}
          >
            Обновить раннер
          </Btn>
        </div>
      ) : null;
    return (
      <>
        {ws.error?.id === id && ws.error.untrusted && !card.error && (
          <div className="hxa__msg hxa__trust" data-tone="warn" role="alert">
            <Icon i="shield-check" />
            <div className="hxa__stack">
              <strong>Машина ждёт доверия</strong>
              <span>
                Хаб открывает страницу машины на своём адресе, поэтому пускает только доверенные машины.{' '}
                {m.canAdmin
                  ? 'Если вы подключили её сами и это ваша машина, доверьтесь ей: после этого откроются чаты.'
                  : 'Довериться ей может владелец тенанта: попросите его, и чаты на машине откроются.'}
              </span>
              {m.canAdmin && (
                <div className="hxa__actions">
                  <Btn variant="primary" size="sm" busy={ws.busyId === id} onClick={() => void ws.trust(id)}>
                    Доверять машине
                  </Btn>
                  <Btn variant="ghost" size="sm" onClick={() => ws.clear()}>
                    Закрыть
                  </Btn>
                </div>
              )}
            </div>
          </div>
        )}
        {ws.error?.id === id && ws.error.ownWork && !card.error && (
          <DebugPanel
            busy={ws.busyId === id}
            failed={ws.error.debugFailed ?? null}
            onOpen={(reason) => void ws.debug(id, reason)}
            onClose={() => ws.clear()}
          />
        )}
        {(card.error || (ws.error?.id === id && !ws.error.untrusted && !ws.error.ownWork)) && (
          <div className="md-err" role="alert">
            <span>{card.error ?? ws.error?.text}</span>
            <button
              type="button"
              className="md-link"
              onClick={() => {
                card.clearError();
                ws.clear();
              }}
            >
              Закрыть
            </button>
          </div>
        )}
        <div className="dh">
          <div>
            <h2>{m.name}</h2>
            <div className="mut sm">
              {cardSub(m)}
              {m.runnerVersion ? ` · раннер ${m.runnerVersion}` : ''}
            </div>
          </div>
          <div className="hd-x row">
            <span className={`pill ${pill.cls}`}>
              <span className="hd-d" />
              {pill.label}
            </span>
            <Btn variant="ghost" size="sm" shape="icon" aria-label="Закрыть" onClick={url.close}>
              <Icon i="x" />
            </Btn>
          </div>
        </div>
        <AcceptMachine m={m} onAccept={card.accept} />
        {fix}
        {(m.runnerVersion || (setup && setup.agents.length > 0)) && (
          <div className="sec" style={{ marginTop: 4 }}>
            <h4>Агенты и авторизация</h4>
            <div className={`${CARD} flat`}>
              {setup?.agents.map((a) => {
                const acc = setup.accounts.find((c) => c.provider === a.provider);
                const statusPill = !a.installed
                  ? { cls: '', text: 'Не установлен' }
                  : a.login === 'out'
                    ? { cls: 'warn', text: 'Не авторизован' }
                    : acc
                      ? { cls: 'ok', text: `Авторизован · ${acc.label}` }
                      : a.login === 'in'
                        ? { cls: 'ok', text: 'Авторизован' }
                        : { cls: '', text: 'Установлен' };
                return (
                  <div key={a.provider} className="v2-ag-row">
                    <div className="row" style={{ minWidth: 0, flex: 1 }}>
                      <span className={`v2-ag-row__ic v2-ag-row__ic--${a.provider}`}>
                        {a.provider === 'claude' ? 'C' : 'X'}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                          <span className="nm sm">{AGENT_NAME[a.provider]}</span>
                          {a.version && <span className="mut2 sm num">v{a.version}</span>}
                        </div>
                        <div style={{ marginTop: 4 }}>
                          <span className={`pill ${statusPill.cls}`}>{statusPill.text}</span>
                        </div>
                        {a.installed && a.login === 'out' && (m.canAdmin || m.mine) && !off && (
                          <div style={{ marginTop: 8 }}>
                            <AgentSignIn
                              machineId={m.id}
                              tenantId={m.tenantId}
                              provider={a.provider}
                              onPoll={card.reload}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
              {m.runnerVersion && (
                <div className="v2-ag-row">
                  <div className="row" style={{ minWidth: 0 }}>
                    <span className="v2-ag-row__ic">H</span>
                    <div>
                      <div className="row" style={{ gap: 6 }}>
                        <span className="nm sm">Раннер harnessly</span>
                        <span className={`pill ${m.runnerOutdated ? 'warn' : 'ok'}`}>
                          v{m.runnerVersion}
                          {m.runnerOutdated ? ' · устарел' : ''}
                        </span>
                      </div>
                      {m.os && <div className="mut2 sm">{m.os}</div>}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
        {mlUrl && (
          <a className="md-ext" href={mlUrl} target="_blank" rel="noopener noreferrer">
            <span className="md-ext__ic">
              <Icon i="activity" size="sm" />
            </span>
            <span className="md-ext__t">
              <b>Подробнее в ML Core</b>
              <small>процессы, логи и графики машины по минутам</small>
            </span>
            <Icon i="arrow-up-right" size="sm" className="md-ext__go" />
          </a>
        )}
        <div className="sec">
          <h4>Чья машина</h4>
          <div className={CARD}>
            <div className="set" style={{ padding: '0 0 12px' }}>
              <div>
                <div className="hd-t">
                  {m.ownerName
                    ? `Владелец — ${m.ownerName}`
                    : `Общий узел${m.teamName ? ` команды ${m.teamName}` : ''}`}
                </div>
              </div>
              {m.canAdmin && (
                <Btn
                  variant="outline"
                  size="sm"
                  aria-disabled={locked}
                  onClick={() => {
                    if (locked) return;
                    card.clearError();
                    url.setDlg('owner');
                  }}
                >
                  Передать
                </Btn>
              )}
            </div>
            <div className="set" style={{ padding: '12px 0 0' }}>
              <div>
                <div className="hd-t">
                  {m.tenantName}
                  {m.teamName ? ` · ${m.teamName}` : ''}
                </div>
              </div>
              {m.canAdmin && (
                <Btn variant="outline" size="sm" disabled={locked} onClick={() => url.setDlg('move')}>
                  Перенести
                </Btn>
              )}
            </div>
          </div>
        </div>
        <AccessSection
          d={d}
          editing={url.tab === 'access'}
          locked={locked}
          onEdit={() => url.setTab('access')}
          onCancel={() => url.setTab(null)}
          onSave={saveAccess}
        />
        {setup && (
          <div className="sec">
            <h4>Окружение и подписка</h4>
            <div className={CARD}>
              <div className="row sp">
                <div>
                  {setup.env ? (
                    <div>
                      Окружение команды применено{' '}
                      <b>
                        {setup.env.applied} из {setup.env.total}
                      </b>
                    </div>
                  ) : (
                    <div className="mut">Окружение: машина ещё не отчиталась</div>
                  )}
                  <div style={{ marginTop: 4 }}>
                    {setup.accounts.length > 0 ? (
                      <>
                        Подписка —{' '}
                        <b>
                          {setup.accounts
                            .map((c) => (c.plan ? `${c.label} (${c.plan})` : c.label))
                            .join(', ')}
                        </b>
                      </>
                    ) : (
                      <span className="mut">Подписка: чатов на машине ещё не было</span>
                    )}
                  </div>
                </div>
                {m.mine && !disabled && m.state !== 'offline' && (
                  <Btn
                    variant="ghost"
                    size="sm"
                    icon="refresh-cw"
                    busy={reapply === 'busy'}
                    disabled={busy != null}
                    onClick={applyAgain}
                  >
                    {reapply === 'sent'
                      ? 'Запущено'
                      : reapply === 'fail'
                        ? 'Не вышло, ещё раз'
                        : 'Применить заново'}
                  </Btn>
                )}
              </div>
            </div>
          </div>
        )}
        <ResourcesSection
          d={d}
          editing={url.tab === 'resources'}
          locked={locked}
          onEdit={() => url.setTab('resources')}
          onCancel={() => url.setTab(null)}
          onApply={apply}
          meters={
            m.cpu != null ? (
              (
                [
                  ['Процессор', m.cpu],
                  ['Память', m.ram],
                  ['Диск', m.disk],
                ] as const
              ).map(([l, v]) =>
                v == null ? null : (
                  <div key={l} className="row" style={{ margin: '6px 0' }}>
                    <span className="mut" style={{ width: 90 }}>
                      {l}
                    </span>
                    <div style={{ flex: 1 }}>
                      <span
                        className="hd-meter"
                        data-t={v > 85 ? 'bad' : v > 65 ? 'warn' : 'ok'}
                        style={{ '--w': `${Math.max(2, Math.min(100, v))}%` } as CSSProperties}
                      >
                        <i />
                      </span>
                    </div>
                    <span className="num" style={{ width: 44 }}>
                      {Math.round(v)}%
                    </span>
                  </div>
                ),
              )
            ) : (
              <div className="mut sm">Появятся, когда машина будет на связи.</div>
            )
          }
        />
        <div className="sec">
          <h4>Нагрузка за сутки</h4>
          <div className="md-load">
            <LoadRow label="Процессор" values={d.series.cpu} off={off} />
            <LoadRow label="Память" values={d.series.ram} off={off} />
            <LoadRow label="Диск" values={d.series.disk} off={off} />
          </div>
        </div>
        <BuilderSection id={id} tenantId={m.tenantId} canAdmin={m.canAdmin} />
        {/* The hub says whom it lists the openings to (canSeeDebug): the creator and who manages the tenant. */}
        {m.canSeeDebug === true && <DebugLog id={id} />}
        <div className="sec">
          <h4>Действия</h4>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {m.canAdmin && renaming === null && busy == null && (
              <Btn variant="outline" size="sm" onClick={() => setRenaming(m.name)}>
                Переименовать
              </Btn>
            )}
            {!disabled && (
              <Btn
                variant="outline"
                size="sm"
                icon="rotate-cw"
                aria-disabled={!canRestart}
                title={
                  !m.canManage ? NEEDS.team_lead : m.state === 'offline' ? 'Машина не на связи' : undefined
                }
                onClick={() => canRestart && url.setDlg('restart')}
              >
                Перезапустить
              </Btn>
            )}
            {!disabled && (
              <Btn
                variant="outline"
                size="sm"
                className="md-danger"
                aria-disabled={!m.canAdmin || busy != null}
                title={!m.canAdmin && m.needs ? NEEDS[m.needs] : undefined}
                onClick={() => m.canAdmin && busy == null && url.setDlg('off')}
              >
                Отключить
              </Btn>
            )}
            {m.canAdmin && (
              <Btn
                variant="outline"
                size="sm"
                icon="trash-2"
                className="md-danger"
                disabled={busy != null}
                onClick={() => url.setDlg('remove')}
              >
                Убрать машину…
              </Btn>
            )}
          </div>
          {m.canAdmin && renaming !== null && (
            <>
              <form
                className="md-rename"
                onSubmit={(e) => {
                  e.preventDefault();
                  void saveName();
                }}
              >
                <input
                  className="hx-set__input"
                  value={renaming}
                  maxLength={60}
                  autoFocus
                  aria-label="Название машины"
                  aria-invalid={cleanName(renaming) === null || undefined}
                  onChange={(e) => setRenaming(e.target.value)}
                />
                <Btn variant="ghost" size="sm" onClick={() => setRenaming(null)}>
                  Отмена
                </Btn>
                <Btn variant="primary" size="sm" type="submit" disabled={cleanName(renaming) === null}>
                  Сохранить
                </Btn>
              </form>
              <p className="md-note">
                Название от 1 до 60 символов. Так машину видят все, у кого есть к ней доступ.
              </p>
            </>
          )}
          {m.canAdmin && (
            <p className="md-note">
              «Убрать машину»: она пропадёт из хаба, её ключ перестанет работать. Сам сервер не удаляется.
            </p>
          )}
        </div>
      </>
    );
  };

  const dialogs =
    d && m ? (
      <MachineDialogs
        dlg={url.dlg}
        m={m}
        plan={d.plan}
        onClose={() => url.setDlg(null)}
        onRestart={(what, when) => {
          url.setDlg(null);
          void card.restart(what, when);
        }}
        onOff={() => {
          url.setDlg(null);
          void card.disable();
        }}
        onMoved={() => {
          url.setDlg(null);
          onRemoved();
        }}
        people={d.candidates}
        ownerError={card.error}
        onOwner={async (userId, history) => {
          const ok = await card.assignOwner(userId, history);
          if (ok) url.setDlg(null);
          return ok;
        }}
        onRemove={() => {
          url.setDlg(null);
          void card.remove().then((ok) => ok && onRemoved());
        }}
      />
    ) : null;

  return (
    <Drawer
      open={open}
      onClose={url.close}
      className="md"
      label="Машина"
      lead={
        <span className="md-ic">
          <Icon i="server" />
        </span>
      }
      title={m?.name ?? ''}
      sub={m ? cardSub(m) : undefined}
      over={<>{dialogs}</>}
    >
      {body()}
    </Drawer>
  );
};
