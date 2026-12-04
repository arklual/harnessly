// The «Устройства» tab of the profile (HRN-1900, docs/hub/devices.md): the person's computers paired with the hub
// through the desktop app, what each lets the hub's agents do with the window closed, and a way to take a right away or
// disconnect the computer. Opened inside the desktop app, the tab also pairs this computer and sets its rights: each
// right turned on is asked again in the app's own system dialog, and a folder is added with the system's picker.
import { useCallback, useEffect, useState, type ReactNode } from 'react';

import type { HubApi as Api } from '../../lib/api';
import { errorText } from '../../lib/errors';
import { currentLang } from '../../lib/i18n';
import type { Device, DeviceGrants } from '../../lib/types';
import { nativeShell, type INativeShell } from '../../../next/lib/native/native';
import { Btn } from '../ui';

/** This computer as the desktop app tells it (hub.device.status of native/bridge/schema.json). */
type LocalState = {
  paired: boolean;
  id?: string;
  hub?: string;
  grants: DeviceGrants;
  link: { state: string; error?: string; lastCall?: string };
  screenPermission: boolean;
};

/** The desktop app this page runs in when it can make this computer a device of the hub; null in a browser. */
const useDeviceShell = (): INativeShell | null | undefined => {
  const [shell, setShell] = useState<INativeShell | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void nativeShell().then((s) => live && setShell(s?.has('hub.device.status') ? s : null));
    return () => {
      live = false;
    };
  }, []);
  return shell;
};

const RIGHTS: [keyof DeviceGrants, string, string][] = [
  ['screen', 'Экран', 'снимок экрана'],
  ['browser', 'Браузер', 'открыть сайт'],
  ['files', 'Папки', 'читать выбранные папки'],
  ['apps', 'Приложения', 'открыть приложение'],
  ['clipboard', 'Буфер обмена', 'прочитать и записать'],
];
const rightName = (r: string) => RIGHTS.find(([k]) => k === r)?.[1] ?? r;

const LINK_STATE: Record<string, string> = {
  off: 'выключена',
  connecting: 'подключается',
  online: 'на связи',
  waiting: 'нет связи, повторит',
  revoked: 'отключено в хабе',
};

const when = (iso: string): string =>
  new Date(iso).toLocaleString(currentLang(), {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

const Card = ({ children }: { children: ReactNode }) => (
  <div className="t-card viz-card dash-tile hd-card flat">{children}</div>
);

/** Whether the hub's switch for devices is on for the person: the list answers, or 404. */
export const useDevicesOn = (api: Api): boolean => {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    api.me
      .devices()
      .then(() => live && setOn(true))
      .catch(() => live && setOn(false));
    return () => {
      live = false;
    };
  }, [api]);
  return on;
};

export const Devices = ({ api }: { api: Api }) => {
  const bridge = useDeviceShell();
  const [list, setList] = useState<Device[] | null>(null);
  const [local, setLocal] = useState<LocalState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      Promise.all([
        api.me.devices().catch(() => ({ devices: [] as Device[] })),
        bridge ? bridge.call('hub.device.status').catch(() => null) : Promise.resolve(null),
      ]).then(([d, l]) => {
        setList(d.devices);
        setLocal(l);
      }),
    [api, bridge],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const act = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const pair = () =>
    act('pair', async () => {
      if (!bridge) return;
      const me = await bridge.call('hub.device.begin');
      const dev = await api.me.pairDevice(me);
      setLocal(await bridge.call('hub.device.finish', { id: dev.id }));
    });
  const unpair = (d: Device) =>
    act('rm:' + d.id, async () => {
      await api.me.removeDevice(d.id);
      if (bridge && local?.id === d.id) setLocal(await bridge.call('hub.device.forget'));
    });
  const revoke = (d: Device, right: string) =>
    act(`rv:${d.id}:${right}`, () => api.me.changeDevice(d.id, { revoke: [right] }));
  const setLocalGrant = (g: DeviceGrants) =>
    act('grants', async () => {
      if (bridge) setLocal(await bridge.call('hub.device.grants', { grants: g }));
    });

  if (list === null || bridge === undefined)
    return <span className="hx-sk" style={{ display: 'block', height: 96 }} />;
  const here = local?.paired ? list.find((d) => d.id === local.id) : undefined;

  return (
    <>
      <div className="mut" style={{ marginBottom: 12 }}>
        Компьютер с приложением Harnessly, подключённый к хабу, доступен агентам хаба даже с закрытым окном
        приложения: снимок экрана, сайт в браузере, файлы выбранных папок, приложения, буфер обмена. Каждое
        право включается на самом компьютере, забрать его можно здесь или там.
      </div>

      {bridge && (
        <Card>
          <div className="hd-t" style={{ marginBottom: 8 }}>
            Этот компьютер
          </div>
          {!local?.paired ? (
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <span className="mut">Не подключён к хабу.</span>
              <Btn size="sm" busy={busy === 'pair'} onClick={() => void pair()}>
                Подключить
              </Btn>
            </div>
          ) : (
            <LocalRights
              local={local}
              busy={busy}
              onSet={(g) => void setLocalGrant(g)}
              onFolder={() =>
                void act('folder', async () => {
                  if (bridge) setLocal(await bridge.call('hub.device.folder'));
                })
              }
            />
          )}
        </Card>
      )}

      <Card>
        <table className="tbl">
          <thead>
            <tr>
              <th>Компьютер</th>
              <th>Связь</th>
              <th>Права агентов</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((d) => (
              <tr key={d.id}>
                <td className="nm">
                  {d.name}
                  {here?.id === d.id && <span className="mut"> · этот</span>}
                  <div className="mut sm">
                    {d.os} {d.arch} · с {when(d.createdAt)}
                  </div>
                </td>
                <td className="mut">{d.online ? 'на связи' : `был ${when(d.lastSeenAt)}`}</td>
                <td>
                  {d.rights.length === 0 && <span className="mut">ничего не разрешено</span>}
                  {d.rights.map((r) => (
                    <span
                      key={r}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginRight: 10 }}
                    >
                      {rightName(r)}
                      {r === 'files' && d.grants.files?.length ? (
                        <span className="mut sm" title={d.grants.files.join('\n')}>
                          ({d.grants.files.length})
                        </span>
                      ) : null}
                      <Btn
                        size="sm"
                        variant="ghost"
                        busy={busy === `rv:${d.id}:${r}`}
                        onClick={() => void revoke(d, r)}
                        title={`Забрать право «${rightName(r)}»`}
                      >
                        ×
                      </Btn>
                    </span>
                  ))}
                  {d.pending?.length ? (
                    <div className="mut sm">
                      Забрано, компьютер узнает при следующем подключении:{' '}
                      {d.pending.map(rightName).join(', ')}
                    </div>
                  ) : null}
                </td>
                <td className="num">
                  <Btn size="sm" variant="ghost" busy={busy === 'rm:' + d.id} onClick={() => void unpair(d)}>
                    Отключить
                  </Btn>
                </td>
              </tr>
            ))}
            {list.length === 0 && (
              <tr>
                <td className="mut" colSpan={4}>
                  Пока ни одного компьютера. Откройте эту вкладку в приложении Harnessly на Mac и нажмите
                  «Подключить».
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
      {error && (
        <p className="mut sm" style={{ marginTop: 8 }}>
          {error}
        </p>
      )}
    </>
  );
};

const LocalRights = ({
  local,
  busy,
  onSet,
  onFolder,
}: {
  local: LocalState;
  busy: string | null;
  onSet: (g: DeviceGrants) => void;
  onFolder: () => void;
}) => {
  const g = local.grants;
  const flip = (k: 'screen' | 'browser' | 'apps' | 'clipboard') => onSet({ ...g, [k]: !g[k] });
  return (
    <>
      <div className="mut sm" style={{ marginBottom: 8 }}>
        Связь с хабом: {LINK_STATE[local.link.state] ?? local.link.state}
        {local.link.error ? ` (${local.link.error})` : ''}
        {local.link.lastCall ? ` · последний вызов: ${local.link.lastCall}` : ''}
      </div>
      {RIGHTS.filter(([k]) => k !== 'files').map(([k, name, d]) => (
        <label key={k} style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '4px 0' }}>
          <input
            type="checkbox"
            checked={!!g[k]}
            disabled={busy === 'grants'}
            onChange={() => flip(k as 'screen' | 'browser' | 'apps' | 'clipboard')}
          />
          <span>{name}</span>
          <span className="mut sm">{d}</span>
          {k === 'screen' && g.screen && !local.screenPermission && (
            <span className="mut sm">
              · macOS ещё не дал запись экрана: Системные настройки → Конфиденциальность → Запись экрана
            </span>
          )}
        </label>
      ))}
      <div style={{ margin: '8px 0 4px' }}>Папки, которые агенты могут читать:</div>
      {(g.files ?? []).map((f) => (
        <div key={f} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <code className="sm">{f}</code>
          <Btn
            size="sm"
            variant="ghost"
            disabled={busy === 'grants'}
            onClick={() => onSet({ ...g, files: (g.files ?? []).filter((x) => x !== f) })}
          >
            Убрать
          </Btn>
        </div>
      ))}
      <Btn size="sm" variant="ghost" icon="plus" busy={busy === 'folder'} onClick={onFolder}>
        Добавить папку
      </Btn>
    </>
  );
};
