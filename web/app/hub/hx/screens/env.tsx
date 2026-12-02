// The «Окружение» screen of the board «Хаб»: what a machine gets installed and set up, layer by layer (organization,
// tenant, team). It follows the board «Окружение — первая версия»: the banner of what this is, «Настраиваете ▾»,
// the layers with their items by kind, and a window to add, change, copy, check in a sandbox and read the logs.
// One implementation for every width and every role: a member sees the same layers, only to read.
import { useEffect, useMemo, useRef, useState } from 'react';

import type { EnvEntryRow } from '../../../hub-api/env';
import { useOrg } from '../../org/context';
import { Head } from '../shell';
import { Btn } from '../ui';
import '../styles/env.css';
import { reposOf, useActions } from './env/actions';
import { useUrl } from './teams/url';
import { AddHome, AddKind, AddLink } from './env/add';
import { ApplyMenu } from './env/apply';
import { Empty, isNotEnabled, LoadFailed, Search, Skeleton } from './env/bits';
import { type SheetCtx, type SheetMode } from './env/ctx';
import { CopyBody } from './env/copy';
import { ItemBody } from './env/item';
import { type LayerActions, LayerCard, type LayerVM } from './env/layers';
import { LogsBody } from './env/logs';
import { MachineStrip } from './env/machine';
import { ADD_KINDS, ADMIN_KINDS, isAddKind } from './env/model';
import { ScopePicker } from './env/picker';
import { AgentProposals } from './env/proposals';
import { TestBody } from './env/sandbox';
import { ApplyPanel, CatalogCards, TabNav, type TabId } from './env/tabs';
import { blocksOf, chainOf, firstTarget, keyOf, metaOf, same, type Target } from './env/scope';
import { Sheet } from './env/sheet';
import { OwnAdd } from './env/own';
import { useCatalog, useEnvData } from './env/state';
import { Toast, useToast } from './env/toast';

const FRESH_MS = 2600;
const TAB_IDS: TabId[] = ['items', 'catalog', 'apply'];

type CatFilter = 'all' | 'mcp' | 'skill' | 'repo' | 'secret';
const CAT_FILTERS: readonly [CatFilter, string][] = [
  ['all', 'Все'],
  ['mcp', 'Инструменты (MCP)'],
  ['skill', 'Скиллы и правила'],
  ['repo', 'Репозитории'],
  ['secret', 'Секреты'],
];
const matchCat = (kind: string, f: CatFilter): boolean => {
  if (f === 'all') return true;
  if (f === 'mcp') return kind === 'mcp';
  if (f === 'skill') return kind === 'skill' || kind === 'rule' || kind === 'doc' || kind === 'plugin';
  if (f === 'repo') return kind === 'repo';
  return kind === 'secret' || kind === 'provider';
};

const SHEET_LABEL: Record<SheetMode['mode'], string> = {
  add: 'Добавить в окружение',
  edit: 'Пункт окружения',
  view: 'Пункт окружения',
  copy: 'Скопировать из другой команды',
  test: 'Проверить в песочнице',
  logs: 'Логи',
};

const Screen = () => {
  const { shell, scope } = useOrg();
  const space = scope.kind === 'tenant' ? scope.tenant.slug : undefined;
  const role = shell.viewer.role;
  const member = role === 'member';
  const data = useEnvData();
  const { layers } = data;
  const [pick, setPick] = useState<Target | null>(null);
  const [q, setQ] = useState('');
  const [openMap, setOpenMap] = useState<Record<string, boolean>>({});
  const [sheet, setSheet] = useState<SheetMode | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  // «Добавить подписку или ключ» on «Модели и подписки» lands here with `?add=provider`: open that form once.
  const [wantAdd, setWantAdd] = useState(() => new URLSearchParams(window.location.search).get('add'));
  const [cat, setCat] = useState<CatFilter>('all');
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const toast = useToast();
  const url = useUrl([]);
  const tab = TAB_IDS.find((t) => t === url.get('tab')) ?? 'items';
  const timers = useRef<number[]>([]);
  useEffect(() => {
    const list = timers.current;
    return () => list.forEach((t) => window.clearTimeout(t));
  }, []);

  const target: Target | null = useMemo(() => {
    if (!layers) return null;
    if (pick && layers.some((l) => same(l, pick))) return pick;
    return firstTarget(layers, role, shell.viewer.teamId);
  }, [layers, pick, role, shell.viewer.teamId]);

  const catalog = useCatalog(!member && layers !== null, target);
  const actions = useActions(layers ?? [], data.refresh, catalog.refresh, toast);

  if (data.error != null && layers === null) {
    return (
      <>
        <Head title="Окружение" />
        {isNotEnabled(data.error) ? (
          <Empty>Окружение ещё не включено</Empty>
        ) : (
          <LoadFailed error={data.error} onRetry={data.reload} />
        )}
      </>
    );
  }
  if (!layers || !target) {
    return (
      <>
        <Head title="Окружение" />
        <Skeleton />
      </>
    );
  }

  const chain = chainOf(layers, target);
  const meta = metaOf(chain[chain.length - 1] ?? { layer: target.layer, title: '' });
  const view = { layers, teams: data.view?.teams ?? [] };
  const canEdit = !member && chain.some((l) => same(l, target) && !l.locked);
  const repos = reposOf(chain);
  const secretNames = [...new Set((catalog.items ?? []).flatMap((c) => c.source.secrets ?? []))].sort();

  const flash = (ids: string[]) => {
    setFresh((f) => new Set([...f, ...ids]));
    timers.current.push(
      window.setTimeout(() => setFresh((f) => new Set([...f].filter((x) => !ids.includes(x)))), FRESH_MS),
    );
  };
  const openSheet = (m: SheetMode) => {
    setSheet(m);
    setSheetOpen(true);
  };
  const closeSheet = () => {
    setSheetOpen(false);
    timers.current.push(window.setTimeout(() => setSheet(null), 220));
  };
  if (wantAdd !== null) {
    setWantAdd(null);
    if (wantAdd === 'provider' && canEdit) {
      setSheet({ mode: 'add', step: 'kind', kind: 'provider' });
      setSheetOpen(true);
    }
  }
  const orgAdmin = layers.some((l) => l.layer === 'org' && !l.locked);
  const ctx: SheetCtx = {
    role,
    view,
    layers,
    target,
    setTarget: (t) => {
      setPick(t);
      setOpenMap({});
      setQ('');
    },
    chain,
    meta,
    catalog: catalog.items,
    repos,
    secretNames,
    orgAdmin,
    actions,
    go: (m) => setSheet(m),
    close: closeSheet,
    canCopy: !member && meta.kind === 'team' && layers.some((l) => l.layer === 'team' && !same(l, target)),
    flash,
  };

  const needle = q.trim();
  const orderedChain = [...chain].reverse();
  const vms = orderedChain.map((layer, index): { vm: LayerVM; blocks: ReturnType<typeof blocksOf> } => {
    const m = metaOf(layer);
    const isTarget = same(layer, target);
    const edit = canEdit && isTarget;
    const filteredItems = cat === 'all' ? layer.items : layer.items.filter((it) => matchCat(it.kind, cat));
    const blocks = blocksOf(filteredItems, q);
    const sub = isTarget ? '' : 'Унаследовано сверху';
    const open = needle !== '' || cat !== 'all' ? blocks.length > 0 : (openMap[keyOf(layer)] ?? true);
    return { vm: { layer, meta: m, index, open, edit, sub }, blocks };
  });
  const shownLayers =
    needle === '' && cat === 'all' ? vms : vms.filter((x) => x.blocks.length > 0 || x.vm.edit);
  const actionsOf = (vm: LayerVM): LayerActions => ({
    onToggle: () => setOpenMap({ ...openMap, [keyOf(vm.layer)]: !vm.open }),
    onAdd: () => openSheet({ mode: 'add', step: 'home' }),
    onOpen: member
      ? null
      : (row: EnvEntryRow) =>
          openSheet({ mode: vm.edit && !row.locked ? 'edit' : 'view', entryId: row.entryId }),
    onPin: (row) => void actions.pin(row),
    onReorder: (ids) => actions.reorder({ layer: vm.layer.layer, scopeId: vm.layer.scopeId }, ids),
    groups: {
      onAdd: (name) => actions.addGroup({ layer: vm.layer.layer, scopeId: vm.layer.scopeId }, name),
      onPatch: actions.patchGroup,
      onRemove: actions.removeGroup,
      onMove: actions.moveToGroup,
      onMine: member ? (g, on) => actions.mineGroup(g.id, g.name, on, space) : null,
    },
    presets: {
      onAdd: (name, groupIds) =>
        actions.addPreset({ layer: vm.layer.layer, scopeId: vm.layer.scopeId }, name, groupIds),
      onPatch: actions.patchPreset,
      onRemove: actions.removePreset,
      onMine: member ? (p) => actions.minePreset(p, space) : null,
    },
    own: member
      ? { info: data.own, onRemove: (row) => void actions.ownRemove(row.itemId, row.name, space) }
      : null,
  });

  const allRows = chain.flatMap((l) => l.items);
  const acts = (
    <>
      {canEdit && (
        <Btn size="sm" variant="primary" icon="plus" onClick={() => openSheet({ mode: 'add', step: 'home' })}>
          Добавить
        </Btn>
      )}
      {canEdit && <ApplyMenu onApply={(when) => actions.applyMachines(target, when)} />}
    </>
  );
  const kinds = ADD_KINDS.filter((k) => !ADMIN_KINDS.includes(k) || orgAdmin);
  return (
    <>
      <Head title="Окружение" acts={acts} />
      <TabNav tab={tab} onTab={(t) => url.put({ tab: t === 'items' ? null : t })} />
      {tab === 'items' && (
        <>
          {orgAdmin && <AgentProposals onChanged={data.refresh} say={toast.say} fail={toast.fail} />}
          <div className="ev-bar" data-block="Что настраиваете и поиск">
            <ScopePicker
              view={view}
              role={role}
              target={target}
              onPick={ctx.setTarget}
              variant="page"
              label={member ? 'Команда' : 'Уровень'}
              disabled={member || (role !== 'admin' && view.layers.filter((l) => !l.locked).length <= 1)}
            />
            <Search
              value={q}
              onChange={setQ}
              placeholder="Найти репозиторий, скилл, MCP"
              label="Найти в окружении"
            />
          </div>
          <div className="row" style={{ marginBottom: 14, flexWrap: 'wrap', gap: 8 }}>
            <div className="hx-set__seg" role="radiogroup" aria-label="Категория">
              {CAT_FILTERS.map(([id, lbl]) => (
                <button
                  key={id}
                  type="button"
                  className="hx-set__seg-item"
                  role="radio"
                  aria-checked={cat === id}
                  onClick={() => setCat(id)}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>
          <div className="ev-layers" data-block="Уровни">
            {shownLayers.map(({ vm, blocks }) => (
              <LayerCard key={keyOf(vm.layer)} vm={vm} rows={blocks} q={q} a={actionsOf(vm)} fresh={fresh} />
            ))}
          </div>
          {member && data.own.can && <OwnAdd onAdd={(req) => actions.ownAdd(req, space)} />}
          {shownLayers.length === 0 && <div className="ev-empty">Ничего не нашлось</div>}
        </>
      )}
      {tab === 'catalog' && (
        <CatalogCards
          items={catalog.items}
          kinds={[...kinds]}
          canAdd={canEdit}
          onAdd={(k) =>
            openSheet(isAddKind(k) ? { mode: 'add', step: 'kind', kind: k } : { mode: 'add', step: 'home' })
          }
        />
      )}
      {tab === 'apply' && (
        <>
          {member && (
            <MachineStrip machines={data.machines} refresh={data.refresh} say={toast.say} fail={toast.fail} />
          )}
          <ApplyPanel
            delivery={data.view?.delivery ?? null}
            rows={allRows}
            onLogs={() => openSheet({ mode: 'logs' })}
            onTest={canEdit ? () => openSheet({ mode: 'test' }) : null}
          />
        </>
      )}
      {sheet && (
        <Sheet open={sheetOpen} label={SHEET_LABEL[sheet.mode]} onClose={closeSheet}>
          {sheet.mode === 'add' && sheet.step === 'home' && <AddHome ctx={ctx} />}
          {sheet.mode === 'add' && sheet.step === 'link' && <AddLink ctx={ctx} />}
          {sheet.mode === 'add' && sheet.step === 'kind' && (
            <AddKind key={sheet.kind} ctx={ctx} kind={sheet.kind} start={sheet.draft} />
          )}
          {(sheet.mode === 'edit' || sheet.mode === 'view') && (
            <ItemBody key={sheet.entryId} ctx={ctx} entryId={sheet.entryId} edit={sheet.mode === 'edit'} />
          )}
          {sheet.mode === 'copy' && <CopyBody ctx={ctx} />}
          {sheet.mode === 'test' && <TestBody ctx={ctx} />}
          {sheet.mode === 'logs' && <LogsBody ctx={ctx} />}
        </Sheet>
      )}
      <Toast toast={toast.toast} onClose={toast.hide} />
    </>
  );
};

export default Screen;
