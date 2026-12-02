// A tenant's machines: 1-in-1 with hab-harnessly-v2 (compact fleet ribbon, collapsible attention, clean filter bar,
// 4-column compute list).
import { useMemo, useState } from 'react';

import type { MachinesList } from '../../../org/api/machines';
import { useNow } from '../../../lib/hooks';
import { useOrg } from '../../../org/context';
import { seatsOn } from '../../flag';
import { Icon } from '../../ui';
import { flatRows, machineSignals } from './calc';
import { MachineAttention } from './attention';
import {
  AddCta,
  FleetRibbon,
  MachineRows,
  SearchBox,
  Seg,
  TableHead,
  type V2MachineTab,
  useMachineSort,
} from './parts';

export const TenantView = ({
  list,
  onOpen,
  onAdd,
}: {
  list: MachinesList;
  onOpen: (id: string) => void;
  onAdd?: () => void;
}) => {
  const { shell } = useOrg();
  const seats = seatsOn(shell.features);
  const uid = shell.viewer.id;
  const now = useNow(60_000);
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<V2MachineTab>('all');
  const [attOpen, setAttOpen] = useState(false);

  const allFlat = useMemo(() => flatRows(list.groups, ''), [list.groups]);
  const signals = useMemo(() => machineSignals(list.groups, now), [list.groups, now]);

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return allFlat.filter((m) => {
      if (tab === 'mine' && !m.mine && m.ownerId !== uid) return false;
      if (tab === 'team' && m.kind !== 'shared') return false;
      if (tab === 'cloud' && !m.cloud) return false;
      if (query) {
        const hay = [m.name, m.ownerName, m.teamName, m.tenantName, m.os, m.purpose]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
  }, [allFlat, tab, q, uid]);

  const ms = useMachineSort();
  const rows = ms.sort(filtered);
  const searching = q.trim() !== '';
  const empty = (searching || tab !== 'all') && rows.length === 0;

  const tabOpts = useMemo(
    () =>
      [
        { id: 'all' as const, label: `Все · ${list.summary.total}` },
        { id: 'mine' as const, label: 'Мои' },
        { id: 'team' as const, label: 'Командные' },
        { id: 'cloud' as const, label: 'Облако и билдеры' },
      ] as const,
    [list.summary.total],
  );

  return (
    <div className="mo">
      <FleetRibbon
        online={list.summary.online}
        total={list.summary.total}
        avgLoad={list.summary.cpuMean}
        issuesCount={signals.length}
        attOpen={attOpen}
        onToggleAtt={() => setAttOpen((o) => !o)}
      />
      {attOpen && signals.length > 0 && <MachineAttention groups={list.groups} onOpen={onOpen} />}
      <div className="v2-bar">
        <Seg options={tabOpts} value={tab} onPick={setTab} label="Фильтр машин" />
        <SearchBox value={q} onChange={setQ} placeholder="Найти машину или владельца…" />
      </div>
      {empty && (
        <div className="hd-empty">
          <span className="hd-empty__ic">
            <Icon i="search" />
          </span>
          <b>Нет машин</b>
          <span>{searching ? `Ничего не нашлось по «${q}».` : 'С таким фильтром ничего не нашлось.'}</span>
        </div>
      )}
      {rows.length > 0 && (
        <div className="t-card viz-card dash-tile hd-card flat">
          <TableHead sorting={ms} />
          <div className="v2-list">
            <MachineRows machines={rows} mode="flat-tenant" now={now} onOpen={onOpen} seats={seats} />
          </div>
        </div>
      )}
      {!searching && list.groups.length === 0 && (
        <div className="mo-empty">
          Пока нет машин
          <AddCta onAdd={onAdd} lead />
        </div>
      )}
    </div>
  );
};
