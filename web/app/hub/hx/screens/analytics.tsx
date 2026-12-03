// The «Аналитика» screen of the board «Хаб». Its own chunk: it loads when the person opens the section.
// The period, the comparison, the chosen metric and the way the chart is drawn live in the address, so a link shows what
// its sender saw. The numbers are asked by the period; the old ones stay (dimmed) until the new ones come.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { AnalyticsData, AnalyticsFrame, AnalyticsQuery, KpiId } from '../../org/api/analytics';
import { orgErrorText } from '../../org/api/errors';
import { useOrg } from '../../org/context';
import type { TeamRef } from '../../org/types';
import { navigate, useLocation } from '../../lib/router';
import { Btn, Icon, usePop } from '../ui';
import { liveOn } from '../flag';
import { Head, Titles } from '../shell';
import { money, plural } from './analytics/calc';
import type { ChartMode } from './analytics/chart';
import { SpendCard, SubsCard, WhereCard } from './analytics/spend';
import { PeriodControls } from './analytics/header';
import { Hero } from './analytics/hero';
import { decodePeriod, encodePeriod, type PickerState, queryOf } from './analytics/period';
import { chartKey, createStore, dataKey, useAnswer } from './analytics/store';
import {
  AttentionCard,
  ChangesCard,
  HeatCard,
  kpiCell,
  Strip,
  type StripCell,
  WasteRows,
} from './analytics/macro';

const KPI_IDS: readonly KpiId[] = [
  'moneyPerMr',
  'yield',
  'timeToMr',
  'mrPerPerson',
  'autonomy',
  'waiting',
  'parallel',
  'toolErrors',
  'reread',
  'sessionStart',
  'cache',
  'skills',
  'cacheWrite1h',
  'mrSurvival',
  'waitingP90',
];
const FIRST_MODE: ChartMode = 'teams';

const ToolsPanel = lazy(() => import('./tools').then((m) => ({ default: m.ToolsPanel })));

/** Unified 4-tab Analytics navigation: Сводка · Расходы и квоты · Инструменты · Сессии. */
const SECTIONS = [
  ['home', 'Сводка'],
  ['money', 'Расходы и квоты'],
  ['tools', 'Инструменты'],
  ['sessions', 'Сессии'],
] as const;
type Section = (typeof SECTIONS)[number][0];
const sectionOf = (s: string | null): Section => {
  if (s === 'money') return 'money';
  if (s === 'tools' || s === 'env') return 'tools';
  if (s === 'sessions' || s === 'res' || s === 'agent') return 'sessions';
  return 'home';
};

const CHARTS: Record<Section, readonly KpiId[]> = {
  home: ['moneyPerMr'],
  money: [],
  tools: ['sessionStart', 'cache', 'reread'],
  sessions: ['autonomy', 'waitingP90', 'toolErrors', 'mrSurvival'],
};
type StripId = KpiId | 'spend' | 'mrs' | 'waste' | 'forecast';
const STRIP: Record<Section, readonly StripId[]> = {
  home: ['spend', 'moneyPerMr', 'mrs', 'yield', 'autonomy', 'waste'],
  money: ['spend', 'forecast', 'waste'],
  tools: ['sessionStart', 'cache', 'cacheWrite1h', 'reread', 'skills'],
  sessions: ['mrs', 'yield', 'timeToMr', 'autonomy', 'toolErrors', 'mrSurvival'],
};

interface Picked {
  picker: PickerState;
  /** The metric opened on a chart of its own (a click on a figure, a link of a signal); null: only the sub-tab's charts. */
  kpi: KpiId | null;
  mode: ChartMode;
  /** Optional team (or sub-team) filter; null = all teams in scope. */
  teamId: string | null;
}

const fromUrl = (frame: AnalyticsFrame, staff: boolean, teams: readonly TeamRef[]): Picked => {
  const q = new URLSearchParams(location.search);
  const k = q.get('k');
  const rawTeam = q.get('team');
  const teamId = staff && rawTeam && teams.some((t) => t.id === rawTeam) ? rawTeam : null;
  return {
    picker: decodePeriod(frame.weeks, { p: q.get('p'), c: q.get('c') }, frame.defaultPeriod),
    kpi: KPI_IDS.find((id) => id === k) ?? null,
    mode: staff && q.get('m') !== 'cmp' ? FIRST_MODE : 'cmp',
    teamId,
  };
};

/** Writes the choice into the address without a new history entry and without waking the router. */
const toUrl = (frame: AnalyticsFrame, p: Picked, staff: boolean): void => {
  const q = new URLSearchParams(location.search);
  const set = (key: string, v: string | null) => (v === null ? q.delete(key) : q.set(key, v));
  const per = encodePeriod(frame.weeks, p.picker);
  set('p', per.p);
  set('c', per.c);
  set('k', p.kpi);
  set('m', staff && p.mode !== FIRST_MODE ? p.mode : null);
  set('team', staff ? p.teamId : null);
  const s = q.toString();
  const next = `${location.pathname}${s ? `?${s}` : ''}${location.hash}`;
  if (next !== `${location.pathname}${location.search}${location.hash}`)
    history.replaceState(history.state, '', next);
};

/** Searchable team-tree scope picker for Analytics: all teams or any team / sub-team in the hierarchy. */
const TeamScopePicker = ({
  teams,
  value,
  onChange,
}: {
  teams: readonly TeamRef[];
  value: string | null;
  onChange: (teamId: string | null) => void;
}) => {
  const root = useRef<HTMLDivElement>(null);
  const pop = usePop(root);
  const [q, setQ] = useState('');

  const flat = useMemo(() => {
    const byId = new Map(teams.map((t) => [t.id, t]));
    const kids = new Map<string, TeamRef[]>();
    const roots: TeamRef[] = [];
    for (const t of teams) {
      if (t.parentTeamId && byId.has(t.parentTeamId)) {
        const list = kids.get(t.parentTeamId) ?? [];
        list.push(t);
        kids.set(t.parentTeamId, list);
      } else {
        roots.push(t);
      }
    }
    const out: { team: TeamRef; depth: number }[] = [];
    const seen = new Set<string>();
    const walk = (t: TeamRef, depth: number) => {
      if (seen.has(t.id) || depth > 16) return;
      seen.add(t.id);
      out.push({ team: t, depth });
      for (const c of kids.get(t.id) ?? []) walk(c, depth + 1);
    };
    for (const r of roots) walk(r, 0);
    return out;
  }, [teams]);

  const active = value ? (teams.find((t) => t.id === value) ?? null) : null;
  const needle = q.trim().toLowerCase();
  const filtered = needle ? flat.filter((x) => x.team.name.toLowerCase().includes(needle)) : flat;

  return (
    <div className="hd-scope-wrap" ref={root} style={{ position: 'relative' }}>
      <button
        type="button"
        className="hx-btn hd-scope"
        data-variant="outline"
        data-size="sm"
        aria-expanded={pop.open}
        aria-haspopup="menu"
        onClick={() => {
          if (!pop.open) setQ('');
          pop.toggle();
        }}
      >
        <Icon i="users" size="sm" />
        <span>{active ? active.name : 'Все команды'}</span>
        <Icon i="chevrons-up-down" size="sm" />
      </button>
      {pop.mounted && (
        <div
          className="hb-pop"
          data-closing={pop.attr}
          role="menu"
          style={{ left: 'auto', right: 0, width: 272, transformOrigin: 'top right' }}
        >
          {teams.length > 3 && (
            <label className="hb-pop__search">
              <Icon i="search" size="sm" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Найти команду..."
                aria-label="Найти команду"
              />
            </label>
          )}
          <div className="hb-pop__label">Срез</div>
          {!needle && (
            <button
              type="button"
              className="hb-pop__item"
              role="menuitem"
              onClick={() => {
                onChange(null);
                pop.close();
              }}
            >
              <Icon i="users" size="sm" />
              <span style={{ flex: 1 }}>Все команды</span>
              {value === null && <Icon i="check" size="sm" />}
            </button>
          )}
          {filtered.map(({ team, depth }) => (
            <button
              key={team.id}
              type="button"
              className="hb-pop__item"
              role="menuitem"
              style={{ paddingLeft: 12 + depth * 16 }}
              onClick={() => {
                onChange(team.id);
                pop.close();
              }}
            >
              {depth > 0 && <span className="mut2">└</span>}
              <span style={{ flex: 1 }}>{team.name}</span>
              {value === team.id && <Icon i="check" size="sm" />}
            </button>
          ))}
          {needle && filtered.length === 0 && <div className="hb-pop__empty">Ничего не нашлось</div>}
        </div>
      )}
    </div>
  );
};

const Skeleton = () => (
  <div className="an-sk" aria-hidden="true">
    <div className="an-sk__tiles">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="hx-sk an-sk__tile" />
      ))}
    </div>
    <div className="hx-sk an-sk__chart" />
  </div>
);

const Failure = ({ title, error, retry }: { title: string; error: unknown; retry: () => void }) => (
  <p className="an-err" role="alert">
    <b>{title}</b>
    <span>{orgErrorText(error)}</span>
    <Btn size="sm" icon="rotate-cw" onClick={retry}>
      Повторить
    </Btn>
  </p>
);

/** One big chart of the board: it asks for its own series and draws it under the metric's name. */
const ChartBlock = ({
  id,
  data,
  query,
  store,
  staff,
  mode,
  onMode,
  teamOrder,
  marker,
}: {
  id: KpiId;
  data: AnalyticsData;
  query: AnalyticsQuery;
  store: ReturnType<typeof createStore>;
  staff: boolean;
  mode: ChartMode;
  onMode: (m: ChartMode) => void;
  teamOrder: readonly string[];
  marker?: { value: string | null; set: (id: string | null) => void };
}) => {
  const key = chartKey(query, id);
  const chart = useAnswer(
    key,
    () => store.chart(query, id),
    () => store.forget(key),
  );
  const kpi = data.kpis.find((k) => k.id === id);
  if (!kpi) return null;
  const shown = chart.data ? (data.kpis.find((k) => k.id === chart.data?.kpi) ?? null) : null;
  return (
    <div data-hx-chart={id}>
      <Hero
        kpi={kpi}
        chart={chart.data}
        fresh={chart.fresh}
        error={chart.error}
        retry={chart.reload}
        staff={staff}
        mode={mode}
        onMode={onMode}
        shownKpi={shown}
        teamOrder={teamOrder}
        {...(marker ? { marker: marker.value, onMarker: marker.set } : {})}
      />
    </div>
  );
};

/** «+12%» against the period before: for money a rise is bad, for merged work it is good. */
const changeOf = (now: number, was: number | null | undefined, upGood: boolean): StripCell['delta'] => {
  if (typeof was !== 'number' || was <= 0) return null;
  const pct = ((now - was) / was) * 100;
  if (Math.abs(pct) < 0.5) return { text: 'как раньше', tone: 'flat' };
  const up = pct > 0;
  return { text: `${up ? '+' : '−'}${Math.round(Math.abs(pct))}%`, tone: up === upGood ? 'good' : 'bad' };
};

const stripCells = (ids: readonly StripId[], d: AnalyticsData): StripCell[] => {
  const out: StripCell[] = [];
  for (const id of ids) {
    if (id === 'spend')
      out.push({
        id,
        label: 'Расход',
        value: money(d.summary.spendUsd),
        delta: changeOf(d.summary.spendUsd, d.summary.prev?.spendUsd, false),
        sub: `${d.summary.sessions} ${plural(d.summary.sessions, 'сессия', 'сессии', 'сессий')}`,
        hint: 'Сколько ушло на агентов за период.',
        go: null,
      });
    else if (id === 'mrs')
      out.push({
        id,
        label: 'Смёрженных MR',
        value: String(d.summary.mrs),
        delta: changeOf(d.summary.mrs, d.summary.prev?.mrs, true),
        sub: null,
        hint: 'MR, сделанные с агентом и влитые в основную ветку за период.',
        go: 'mrPerPerson',
      });
    else if (id === 'forecast') {
      const f = d.summary.forecastUsd;
      if (typeof f !== 'number') continue;
      const b = d.summary.budgetUsd;
      out.push({
        id,
        label: 'Прогноз на месяц',
        value: money(f),
        delta: null,
        sub: typeof b === 'number' && b > 0 ? `бюджет ${money(b)}` : null,
        hint: 'Сколько выйдет за месяц, если расход пойдёт теми же темпами.',
        go: null,
      });
    } else if (id === 'waste') {
      if (!d.waste) continue;
      const share = d.waste.totalUsd > 0 ? Math.round((d.waste.wasteUsd / d.waste.totalUsd) * 100) : 0;
      out.push({
        id,
        label: 'Ушло впустую',
        value: `${share}%`,
        delta: null,
        sub: money(d.waste.wasteUsd),
        hint: 'Доля расхода, которая не дала результата.',
        go: null,
      });
    } else {
      const k = d.kpis.find((x) => x.id === id);
      if (k) out.push(kpiCell(k));
    }
  }
  return out;
};

const Body = ({ frame }: { frame: AnalyticsFrame }) => {
  const { api, shell, base } = useOrg();
  const live = liveOn(shell.features);
  // The change pinned on the big charts; the list of changes pins it too (HRN-1686).
  const [pinned, setPinned] = useState<string | null>(null);
  const staff = shell.viewer.role !== 'member';
  const store = useMemo(() => createStore(api), [api]);
  const [picked, setPicked] = useState<Picked>(() => fromUrl(frame, staff, shell.teams));
  // A link into the open screen (a signal's «Смотреть», a sub-tab of the menu) changes the address with a new entry.
  const { search } = useLocation();
  const [seenSearch, setSeenSearch] = useState(search);
  if (search !== seenSearch) {
    setSeenSearch(search);
    const k = new URLSearchParams(search).get('k');
    const id = KPI_IDS.find((x) => x === k);
    if (id && id !== picked.kpi) setPicked((p) => ({ ...p, kpi: id }));
  }
  const sec = sectionOf(new URLSearchParams(search).get('s'));
  const { picker, kpi: kpiId, mode, teamId } = picked;
  const teamOrder = useMemo(() => shell.teams.map((t) => t.name), [shell.teams]);

  useEffect(() => toUrl(frame, picked, staff), [frame, picked, staff]);

  const query = useMemo(
    () => ({ ...queryOf(frame.weeks, picker), teamId }),
    // The ranges and team scope decide the query; a click that only moves the open tab does not ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [frame.weeks, picker.a, picker.b, picker.free, teamId],
  );
  const dKey = dataKey(query);
  const data = useAnswer(
    dKey,
    () => store.data(query),
    () => store.forget(dKey),
  );

  const onPicker = useCallback((next: PickerState) => setPicked((p) => ({ ...p, picker: next })), []);
  const onMode = useCallback((m: ChartMode) => setPicked((p) => ({ ...p, mode: m })), []);
  const onTeam = useCallback((next: string | null) => setPicked((p) => ({ ...p, teamId: next })), []);
  // A click on a figure opens the chart of its metric: on the sub-tab's own chart, or one added at the end.
  const onGo = useCallback((id: KpiId) => {
    setPicked((p) => ({ ...p, kpi: id }));
    window.setTimeout(() => {
      document
        .querySelector(`[data-hx-chart="${id}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 160);
  }, []);
  const goSection = (to: Section) => {
    const q = new URLSearchParams(location.search);
    if (to === 'home') q.delete('s');
    else q.set('s', to);
    const qs = q.toString();
    navigate(`${location.pathname}${qs ? `?${qs}` : ''}`);
  };

  const d = data.data;

  const marker = live ? { value: pinned, set: setPinned } : undefined;
  const chartProps = { query, store, staff, mode, onMode, teamOrder, marker };
  const extra = kpiId && !CHARTS[sec].includes(kpiId) ? kpiId : null;
  const pickChange = live
    ? (id: string) => {
        const next = pinned === id ? null : id;
        setPinned(next);
        if (next)
          document
            .querySelector('[data-hx-part="chart"]')
            ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    : undefined;
  const allChanges = () => goSection('sessions');
  const changes = d && (
    <ChangesCard
      changes={d.changes}
      selected={pinned}
      {...(pickChange ? { onPick: pickChange } : {})}
      onAll={allChanges}
    />
  );
  const charts = (ids: readonly KpiId[]) =>
    d && ids.map((id) => <ChartBlock key={id} id={id} data={d} {...chartProps} />);

  return (
    <>
      <Head
        title="Аналитика"
        scope={false}
        acts={
          <>
            {staff && shell.teams.length > 0 && (
              <TeamScopePicker teams={shell.teams} value={teamId} onChange={onTeam} />
            )}
            <PeriodControls
              weeks={frame.weeks}
              change={frame.lastChange}
              state={picker}
              onChange={onPicker}
              compact
            />
          </>
        }
      />
      <nav className="hx-set__nav hb-tabs hd-tabs" aria-label="Разделы аналитики">
        {SECTIONS.map(([id, lbl]) => (
          <button
            key={id}
            type="button"
            className="hx-set__nav-item"
            aria-current={sec === id}
            onClick={() => goSection(id)}
          >
            <span>{lbl}</span>
          </button>
        ))}
      </nav>
      <div className="dash hb-dash anx" data-busy={d && !data.fresh && !data.error ? '1' : undefined}>
        {data.error && !data.fresh ? (
          <Failure title="Не удалось загрузить аналитику" error={data.error} retry={data.reload} />
        ) : !d ? (
          <Skeleton />
        ) : (
          <div className="an-stage">
            <div className="mx">
              <Strip cells={stripCells(STRIP[sec], d)} onGo={onGo} />
              {sec === 'home' && (
                <>
                  {staff && <AttentionCard signals={d.signals} base={base} />}
                  {charts(CHARTS.home)}
                  {staff && d.waste ? <WasteRows waste={d.waste} /> : null}
                  {staff && d.peers && <HeatCard peers={d.peers} kpis={d.kpis} onGo={onGo} />}
                </>
              )}
              {sec === 'money' && (
                <>
                  <SpendCard query={query} staff={staff} />
                  <WhereCard query={query} staff={staff} />
                  {staff && d.waste ? <WasteRows waste={d.waste} /> : null}
                  <SubsCard query={query} />
                </>
              )}
              {sec === 'tools' && (
                <>
                  {charts(CHARTS.tools)}
                  {staff && (
                    <Suspense fallback={<Skeleton />}>
                      <ToolsPanel embedded />
                    </Suspense>
                  )}
                </>
              )}
              {sec === 'sessions' && (
                <>
                  {changes}
                  {charts(CHARTS.sessions)}
                  {staff && d.peers && <HeatCard peers={d.peers} kpis={d.kpis} onGo={onGo} />}
                </>
              )}
              {extra && charts([extra])}
            </div>
          </div>
        )}
      </div>
    </>
  );
};

const Screen = () => {
  const { api, base } = useOrg();
  const frame = useAnswer(
    base,
    () => api.analyticsFrame(),
    () => undefined,
  );
  if (frame.data) return <Body key={base} frame={frame.data} />;
  return (
    <>
      <div className="hb-head hd-head">
        <Titles title="Аналитика" lead="Считаем" />
      </div>
      <div className="dash hb-dash anx">
        {frame.error ? (
          <Failure title="Не удалось загрузить аналитику" error={frame.error} retry={frame.reload} />
        ) : (
          <Skeleton />
        )}
      </div>
    </>
  );
};

export default Screen;
