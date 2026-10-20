import { issueUrlOf } from '@/lib/site';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { CircleHelp, RefreshCw, TriangleAlert } from 'lucide-react';
import { appFetch } from '@/lib/app-path';
import useIsMobile from '@/hooks/use-is-mobile';
import { formatModelDisplayName } from '@/lib/claude-tokens';
import type { ITeamUsage } from '@/lib/hl-usage/types';
import EChart from '@/components/agents/stats/echart';
import {
  activityByDay,
  cacheHitRate,
  change,
  factsIn,
  historyStart,
  leaderboard,
  mergeTeam,
  personColorIndex,
  personName,
  projectBars,
  punchcard,
  ratio,
  seriesByKey,
  sessionsIn,
  shiftDay,
  taskRows,
  todayKey,
  totals,
  windowFor,
  type IFilters,
  type IPersonSession,
  type ITeamData,
  type ITotals,
  type TPeriod,
  type TProviderFilter,
} from '@/components/agents/stats/aggregate';
import {
  baseAnimation,
  baseTooltip,
  categoryAxis,
  clickableLegend,
  colorAt,
  dashedAxisPointer,
  itemHoverState,
  useChartTheme,
  valueAxis,
  verticalGradient,
  withAlpha,
  type IChartTheme,
} from '@/components/agents/stats/chart-theme';

// --- formatting ---

const nf = new Intl.NumberFormat('ru-RU');
const n0 = (v: number) => nf.format(Math.round(v));
const money = (v: number) => (v >= 100 ? `$${n0(v)}` : `$${v.toFixed(v >= 10 ? 1 : 2).replace('.', ',')}`);
const tokens = (v: number) => {
  if (v >= 1e9) return `${(v / 1e9).toFixed(1).replace('.', ',')} млрд`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(1).replace('.', ',')} млн`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1).replace('.', ',')} тыс.`;
  return n0(v);
};
const pct = (v: number | null, digits = 0) =>
  v === null ? '—' : `${(v * 100).toFixed(digits).replace('.', ',')}%`;
const hours = (v: number) => (v >= 10 ? `${n0(v)} ч` : `${v.toFixed(1).replace('.', ',')} ч`);
const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const shortDay = (day: string) => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const modelName = (model: string) => (model.startsWith('claude') ? formatModelDisplayName(model) : model);
const genitive = (person: string) =>
  (({ Роман: 'Романа', Сергей: 'Сергея', Кирилл: 'Кирилла' }) as Record<string, string>)[
    personName(person)
  ] ?? personName(person);

const PERIODS: { value: TPeriod; label: string }[] = [
  { value: 7, label: '7 дней' },
  { value: 30, label: '30 дней' },
  { value: 90, label: '90 дней' },
  { value: 365, label: 'Год' },
];
const PROVIDERS: { value: TProviderFilter; label: string }[] = [
  { value: 'all', label: 'Все агенты' },
  { value: 'claude', label: 'Claude' },
  { value: 'codex', label: 'Codex' },
];

// --- data ---

const useTeamUsage = () => {
  const [team, setTeam] = useState<ITeamUsage | null>(null);
  const [error, setError] = useState('');
  const [requested, setRequested] = useState(0);
  const [settled, setSettled] = useState(-1);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await appFetch('/api/platform/stats');
        if (!res.ok)
          throw new Error(res.status === 403 ? 'Нет доступа к статистике' : 'Статистика не загрузилась');
        const data = (await res.json()) as ITeamUsage;
        if (cancelled) return;
        setTeam(data);
        setError('');
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Статистика не загрузилась');
      } finally {
        if (!cancelled) setSettled(requested);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [requested]);

  const reload = useCallback(() => setRequested((count) => count + 1), []);

  useEffect(() => {
    if (!team) return undefined;
    const collecting = team.runtimes.some((r) => r.report?.collecting);
    const timer = window.setTimeout(reload, collecting ? 10_000 : 300_000);
    return () => window.clearTimeout(timer);
  }, [team, reload]);

  return { team, error, loading: settled !== requested, reload };
};

// --- building blocks ---

const Hint = ({ text }: { text: string }) => (
  <span className="ts-hint" tabIndex={0} aria-label={text} data-tip={text}>
    <CircleHelp aria-hidden="true" />
  </span>
);

interface IPanelProps {
  title: string;
  sub?: ReactNode;
  span: 4 | 5 | 6 | 7 | 8 | 12;
  hint?: string;
  children: ReactNode;
}

const Panel = ({ title, sub, span, hint, children }: IPanelProps) => (
  <section className={`ts-panel ts-span-${span}`}>
    <header className="ts-panel-head">
      <div>
        <h2 className="ts-panel-title">
          {title}
          {hint && <Hint text={hint} />}
        </h2>
        {sub && <p className="ts-panel-sub">{sub}</p>}
      </div>
    </header>
    <div className="ts-panel-body">{children}</div>
  </section>
);

const Empty = ({ height, text = 'Нет данных за этот период' }: { height: number; text?: string }) => (
  <div className="ts-empty" style={{ height }}>
    {text}
  </div>
);

interface ITileProps {
  label: string;
  value: string;
  delta: number | null;
  sub?: string;
  hint: string;
  /** For costs and errors a rise is bad news, so the colour flips. */
  inverse?: boolean;
}

const Tile = ({ label, value, delta, sub, hint, inverse }: ITileProps) => {
  const good = delta === null || Math.abs(delta) < 0.005 ? null : delta > 0 !== !!inverse;
  return (
    <div className="ts-tile">
      <span className="ts-tile-label">
        {label}
        <Hint text={hint} />
      </span>
      <strong className="ts-tile-value">{value}</strong>
      <span className="ts-tile-foot">
        {delta !== null && (
          <span className={`ts-trend${good === null ? '' : good ? ' ts-trend-up' : ' ts-trend-down'}`}>
            {delta > 0 ? '↑' : delta < 0 ? '↓' : '→'} {pct(Math.abs(delta))}
          </span>
        )}
        {sub && <span className="ts-tile-sub">{sub}</span>}
      </span>
    </div>
  );
};

interface ISegmentedProps<T extends string | number> {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}

const Segmented = <T extends string | number>({ label, value, options, onChange }: ISegmentedProps<T>) => (
  <div className="ts-segmented" role="radiogroup" aria-label={label}>
    {options.map((o) => (
      <button
        key={o.value}
        type="button"
        role="radio"
        aria-checked={o.value === value}
        className={o.value === value ? 'ts-seg-on' : ''}
        onClick={() => onChange(o.value)}
      >
        {o.label}
      </button>
    ))}
  </div>
);

// --- chart options ---

const tooltipRows = (rows: { color?: string; label: string; value: string }[], head: string) =>
  `<div style="font-weight:600;margin-bottom:6px">${head}</div>` +
  rows
    .map(
      (r) =>
        `<div style="display:flex;align-items:center;gap:8px;justify-content:space-between;min-width:170px"><span style="display:inline-flex;align-items:center;gap:6px">${r.color ? `<span style="width:8px;height:8px;border-radius:3px;background:${r.color}"></span>` : ''}${r.label}</span><b style="font-variant-numeric:tabular-nums">${r.value}</b></div>`,
    )
    .join('');

const stackedBars = (
  t: IChartTheme,
  days: string[],
  series: { name: string; color: string; values: number[] }[],
  format: (v: number) => string,
) => ({
  ...baseAnimation(),
  grid: { left: 8, right: 8, top: 36, bottom: 4, containLabel: true },
  legend: clickableLegend(t, { data: series.map((s) => s.name) }),
  tooltip: baseTooltip(t, {
    trigger: 'axis',
    axisPointer: { type: 'shadow', shadowStyle: { color: withAlpha(t.axis, 0.06) } },
    formatter: (params: { dataIndex: number }[]) => {
      const at = params[0]?.dataIndex ?? 0;
      const rows = series
        .filter((s) => s.values[at] > 0)
        .map((s) => ({ color: s.color, label: s.name, value: format(s.values[at]) }));
      const sum = series.reduce((acc, s) => acc + s.values[at], 0);
      return tooltipRows(
        series.length > 1 ? [...rows, { label: 'Всего', value: format(sum) }] : rows,
        shortDay(days[at]),
      );
    },
  }),
  xAxis: categoryAxis(t, days.map(shortDay)),
  yAxis: valueAxis(t, {
    axisLabel: { color: t.axis, fontFamily: t.fontFamily, fontSize: 11, formatter: (v: number) => format(v) },
  }),
  series: series.map((s, i) => ({
    name: s.name,
    type: 'bar',
    stack: 'total',
    barMaxWidth: 22,
    data: s.values,
    itemStyle: {
      color: s.color,
      // Only the top segment of the stack gets the rounded 4px data-end.
      borderRadius: i === series.length - 1 ? [4, 4, 0, 0] : 0,
      borderColor: t.surface,
      borderWidth: series.length > 1 ? 1 : 0,
    },
    ...itemHoverState(undefined, 0.35),
  })),
});

const calendarOption = (t: IChartTheme, values: Map<string, number>, end: string, days: number) => {
  const start = shiftDay(end, -(days - 1));
  const data: [string, number][] = [];
  for (let d = start; d <= end; d = shiftDay(d, 1)) data.push([d, values.get(d) ?? 0]);
  const max = Math.max(1, ...data.map(([, v]) => v));
  // Quartile steps so one marathon day doesn't wash out the rest.
  const positive = data
    .map(([, v]) => v)
    .filter((v) => v > 0)
    .sort((a, b) => a - b);
  const q = (p: number) => positive[Math.min(positive.length - 1, Math.floor(p * positive.length))] ?? max;
  const steps = [1, q(0.25), q(0.5), q(0.75)].map((v, i, all) => Math.max(v, (all[i - 1] ?? 0) + 1));
  return {
    ...baseAnimation(),
    tooltip: baseTooltip(t, {
      formatter: (p: { value: [string, number] }) =>
        tooltipRows(
          [{ label: 'Промптов', value: n0(p.value[1]) }],
          `${shortDay(p.value[0])} ${p.value[0].slice(0, 4)}`,
        ),
    }),
    visualMap: {
      type: 'piecewise',
      show: false,
      pieces: [
        { max: 0, color: t.ramp[0] },
        { min: steps[0], max: steps[1] - 1, color: t.ramp[1] },
        { min: steps[1], max: steps[2] - 1, color: t.ramp[2] },
        { min: steps[2], max: steps[3] - 1, color: t.ramp[3] },
        { min: steps[3], color: t.ramp[4] },
      ],
    },
    calendar: {
      range: [start, end],
      top: 22,
      left: 34,
      right: 6,
      bottom: 4,
      cellSize: ['auto', 14],
      orient: 'horizontal',
      splitLine: { show: false },
      itemStyle: { color: t.ramp[0], borderColor: t.surface, borderWidth: 3, borderRadius: 3 },
      yearLabel: { show: false },
      dayLabel: {
        firstDay: 1,
        nameMap: ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'],
        color: t.axis,
        fontSize: 10,
        fontFamily: t.fontFamily,
      },
      monthLabel: { nameMap: MONTHS, color: t.axis, fontSize: 11, fontFamily: t.fontFamily },
    },
    series: [
      {
        type: 'heatmap',
        coordinateSystem: 'calendar',
        data,
        itemStyle: { borderRadius: 3, borderColor: t.surface, borderWidth: 3 },
        emphasis: { itemStyle: { borderColor: t.text, borderWidth: 1 } },
      },
    ],
  };
};

const punchcardOption = (t: IChartTheme, grid: number[][]) => {
  const data: [number, number, number][] = [];
  let max = 1;
  grid.forEach((row, weekday) =>
    row.forEach((v, hour) => {
      data.push([hour, weekday, v]);
      max = Math.max(max, v);
    }),
  );
  return {
    ...baseAnimation(),
    grid: { left: 30, right: 6, top: 6, bottom: 22 },
    tooltip: baseTooltip(t, {
      formatter: (p: { value: [number, number, number] }) =>
        tooltipRows(
          [{ label: 'Промптов', value: n0(p.value[2]) }],
          `${WEEKDAYS[p.value[1]]}, ${p.value[0]}:00–${p.value[0] + 1}:00`,
        ),
    }),
    xAxis: {
      type: 'category',
      data: Array.from({ length: 24 }, (_, h) => String(h)),
      splitArea: { show: false },
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: t.axis, fontSize: 10, interval: 2, fontFamily: t.fontFamily },
    },
    yAxis: {
      type: 'category',
      data: WEEKDAYS,
      inverse: true,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: t.axis, fontSize: 11, fontFamily: t.fontFamily },
    },
    visualMap: { show: false, min: 0, max, inRange: { color: t.ramp } },
    series: [
      {
        type: 'heatmap',
        data,
        itemStyle: { borderColor: t.surface, borderWidth: 2, borderRadius: 3 },
        emphasis: { itemStyle: { borderColor: t.text, borderWidth: 1 } },
      },
    ],
  };
};

const horizontalBars = (
  t: IChartTheme,
  bars: { name: string; value: number; extra: Record<string, number> }[],
) => ({
  ...baseAnimation(),
  grid: { left: 8, right: 56, top: 4, bottom: 4, containLabel: true },
  tooltip: baseTooltip(t, {
    trigger: 'item',
    formatter: (p: { dataIndex: number }) => {
      const b = bars[p.dataIndex];
      return tooltipRows(
        [
          { label: 'Стоимость', value: money(b.value) },
          { label: 'Ответов модели', value: n0(b.extra.calls) },
          { label: 'Выходных токенов', value: tokens(b.extra.output) },
        ],
        b.name,
      );
    },
  }),
  xAxis: { type: 'value', show: false },
  yAxis: {
    type: 'category',
    data: bars.map((b) => b.name),
    inverse: true,
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: { color: t.text, fontSize: 12, fontFamily: t.fontFamily, width: 130, overflow: 'truncate' },
  },
  series: [
    {
      type: 'bar',
      data: bars.map((b, i) => ({
        value: b.value,
        itemStyle: { color: i === 0 ? colorAt(t, 0) : withAlpha(colorAt(t, 0), 0.55) },
      })),
      barMaxWidth: 16,
      itemStyle: { borderRadius: [0, 4, 4, 0] },
      label: {
        show: true,
        position: 'right',
        color: t.axis,
        fontSize: 11,
        fontFamily: t.fontFamily,
        formatter: (p: { value: number }) => money(p.value),
      },
      ...itemHoverState(undefined, 0.5),
    },
  ],
});

const rateLine = (
  t: IChartTheme,
  days: string[],
  name: string,
  values: (number | null)[],
  color: string,
) => ({
  ...baseAnimation(),
  grid: { left: 8, right: 12, top: 12, bottom: 4, containLabel: true },
  tooltip: baseTooltip(t, {
    trigger: 'axis',
    axisPointer: dashedAxisPointer(t),
    formatter: (params: { dataIndex: number }[]) => {
      const at = params[0]?.dataIndex ?? 0;
      return tooltipRows([{ color, label: name, value: pct(values[at], 1) }], shortDay(days[at]));
    },
  }),
  xAxis: categoryAxis(t, days.map(shortDay), { boundaryGap: false }),
  yAxis: valueAxis(t, {
    axisLabel: { color: t.axis, fontSize: 11, fontFamily: t.fontFamily, formatter: (v: number) => pct(v) },
  }),
  series: [
    {
      name,
      type: 'line',
      data: values,
      connectNulls: true,
      smooth: 0.25,
      symbol: 'circle',
      symbolSize: 6,
      showSymbol: false,
      lineStyle: { width: 2, color },
      itemStyle: { color, borderColor: t.surface, borderWidth: 2 },
      areaStyle: { color: verticalGradient(color, 0.22, 0.01) },
    },
  ],
});

// --- view ---

const StatsView = () => {
  const { team, error, loading, reload } = useTeamUsage();
  const theme = useChartTheme();
  const [period, setPeriod] = useState<TPeriod>(30);
  const [people, setPeople] = useState<string[]>([]);
  const [provider, setProvider] = useState<TProviderFilter>('all');
  const [sessionSort, setSessionSort] = useState<'cost' | 'prompts' | 'end'>('cost');

  const data: ITeamData | null = useMemo(() => (team ? mergeTeam(team) : null), [team]);
  const filters: IFilters = useMemo(() => ({ period, people, provider }), [period, people, provider]);
  const end = todayKey();
  const w = useMemo(() => windowFor(period, end), [period, end]);
  const prev = useMemo(() => windowFor(period, end, 1), [period, end]);

  const cur = useMemo(() => (data ? totals(data, filters, w) : null), [data, filters, w]);
  const comparable = useMemo(() => {
    const start = data ? historyStart(data, filters) : null;
    return !!start && start <= prev.from;
  }, [data, filters, prev]);
  const before = useMemo(() => (data ? totals(data, filters, prev) : null), [data, filters, prev]);

  const togglePerson = (person: string) =>
    setPeople((current) =>
      current.includes(person) ? current.filter((p) => p !== person) : [...current, person],
    );

  if (error && !team) {
    return (
      <div className="ts-root">
        <div className="ts-state">
          <TriangleAlert /> {error}
          <button type="button" className="ts-btn" onClick={() => void reload()}>
            Повторить
          </button>
        </div>
      </div>
    );
  }
  if (!data || !cur || !before || !theme) {
    return (
      <div className="ts-root" aria-busy="true">
        <div className="ts-head">
          <div>
            <h1 className="ts-title">Статистика</h1>
            <p className="ts-sub">Собираем данные со всех машин…</p>
          </div>
        </div>
        {!comparable && (
          <p className="ts-note">
            Сравнение с прошлым периодом появится, когда истории станет больше выбранного периода: сейчас она
            начинается позже, чем прошлый период.
          </p>
        )}
        <div className="ts-tiles">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="ts-tile ts-skeleton" />
          ))}
        </div>
        <div className="ts-grid">
          <div className="ts-panel ts-span-12 ts-skeleton" style={{ height: 220 }} />
          <div className="ts-panel ts-span-8 ts-skeleton" style={{ height: 320 }} />
          <div className="ts-panel ts-span-4 ts-skeleton" style={{ height: 320 }} />
        </div>
      </div>
    );
  }

  return (
    <StatsBody
      data={data}
      theme={theme}
      filters={filters}
      w={w}
      cur={cur}
      before={before}
      period={period}
      setPeriod={setPeriod}
      provider={provider}
      setProvider={setProvider}
      togglePerson={togglePerson}
      clearPeople={() => setPeople([])}
      loading={loading}
      reload={() => void reload()}
      comparable={comparable}
      sessionSort={sessionSort}
      setSessionSort={setSessionSort}
      generatedAt={team?.runtimes.find((r) => r.report)?.report?.generatedAt ?? null}
    />
  );
};

interface IBodyProps {
  data: ITeamData;
  theme: IChartTheme;
  filters: IFilters;
  w: ReturnType<typeof windowFor>;
  cur: ITotals;
  before: ITotals;
  period: TPeriod;
  setPeriod: (p: TPeriod) => void;
  provider: TProviderFilter;
  setProvider: (p: TProviderFilter) => void;
  togglePerson: (p: string) => void;
  clearPeople: () => void;
  loading: boolean;
  reload: () => void;
  comparable: boolean;
  sessionSort: 'cost' | 'prompts' | 'end';
  setSessionSort: (s: 'cost' | 'prompts' | 'end') => void;
  generatedAt: string | null;
}

const StatsBody = ({
  data,
  theme: t,
  filters,
  w,
  cur,
  before,
  period,
  setPeriod,
  provider,
  setProvider,
  togglePerson,
  clearPeople,
  loading,
  reload,
  comparable,
  sessionSort,
  setSessionSort,
  generatedAt,
}: IBodyProps) => {
  const personColor = useCallback(
    (person: string) => colorAt(t, personColorIndex(person, data.people.indexOf(person))),
    [t, data.people],
  );
  const picked = filters.people.length ? data.people.filter((p) => filters.people.includes(p)) : data.people;

  const promptsByPerson = useMemo(
    () =>
      picked.map((person) => {
        const byDay = activityByDay(data, filters, w, person);
        return {
          name: personName(person),
          color: personColor(person),
          values: w.days.map((d) => byDay.get(d)?.prompts ?? 0),
        };
      }),
    [data, filters, w, picked, personColor],
  );

  const board = useMemo(() => leaderboard(data, filters, w), [data, filters, w]);
  const boardMax = Math.max(1, ...board.map((r) => r.prompts));

  const facts = useMemo(() => factsIn(data, filters, w), [data, filters, w]);
  const costByModel = useMemo(
    () =>
      seriesByKey(
        facts,
        w,
        (f) => modelName(f.model),
        (f) => f.cost,
        5,
      ).map((s) => ({ name: s.name, color: colorAt(t, s.colorIndex), values: s.values })),
    [facts, w, t],
  );

  const hoursByPerson = useMemo(
    () =>
      picked.map((person) => {
        const byDay = activityByDay(data, filters, w, person);
        return {
          name: personName(person),
          color: personColor(person),
          values: w.days.map((d) => (byDay.get(d)?.turnMs ?? 0) / 3_600_000),
        };
      }),
    [data, filters, w, picked, personColor],
  );

  const calendarValues = useMemo(() => {
    const year = windowFor(365);
    const byDay = activityByDay(data, filters, year);
    return new Map([...byDay.entries()].map(([d, v]) => [d, v.prompts]));
  }, [data, filters]);
  const yearActiveDays = [...calendarValues.values()].filter((v) => v > 0).length;
  const yearPrompts = [...calendarValues.values()].reduce((a, b) => a + b, 0);
  const streak = useMemo(() => {
    let best = 0,
      run = 0,
      current = 0;
    const days = windowFor(365).days;
    for (const d of days) {
      if ((calendarValues.get(d) ?? 0) > 0) {
        run++;
        best = Math.max(best, run);
      } else run = 0;
    }
    for (let i = days.length - 1; i >= 0; i--) {
      if ((calendarValues.get(days[i]) ?? 0) > 0) current++;
      else if (i < days.length - 1) break;
    }
    return { best, current };
  }, [calendarValues]);

  const punch = useMemo(() => punchcard(data, filters, w), [data, filters, w]);
  const projects = useMemo(() => projectBars(data, filters, w, 10), [data, filters, w]);

  const quality = useMemo(() => {
    const byDay = activityByDay(data, filters, w);
    return {
      errors: w.days.map((d) => {
        const v = byDay.get(d);
        return v ? ratio(v.toolErrors, v.tools) : null;
      }),
    };
  }, [data, filters, w]);
  const cacheByDay = useMemo(
    () =>
      w.days.map((d) => {
        const dayFacts = facts.filter((f) => f.day === d);
        return cacheHitRate(
          dayFacts.reduce(
            (a, f) => ({
              input: a.input + f.input,
              cacheRead: a.cacheRead + f.cacheRead,
              cacheWrite: a.cacheWrite + f.cacheWrite,
            }),
            { input: 0, cacheRead: 0, cacheWrite: 0 },
          ),
        );
      }),
    [facts, w],
  );

  const sessions = useMemo(() => sessionsIn(data, filters, w), [data, filters, w]);
  const tasks = useMemo(() => taskRows(sessions).slice(0, 12), [sessions]);
  const topSessions = useMemo(
    () =>
      [...sessions]
        .sort((a, b) =>
          sessionSort === 'cost'
            ? b.cost - a.cost
            : sessionSort === 'prompts'
              ? b.prompts - a.prompts
              : b.end - a.end,
        )
        .slice(0, 15),
    [sessions, sessionSort],
  );

  const promptsOption = useMemo(() => stackedBars(t, w.days, promptsByPerson, n0), [t, w, promptsByPerson]);
  const [costBy, setCostBy] = useState<'model' | 'person'>('model');
  const costByPerson = useMemo(
    () =>
      picked.map((person) => {
        const values = w.days.map(() => 0);
        const index = new Map(w.days.map((d, i) => [d, i]));
        for (const f of facts)
          if (f.person === person) {
            const at = index.get(f.day);
            if (at !== undefined) values[at] += f.cost;
          }
        return { name: personName(person), color: personColor(person), values };
      }),
    [facts, w, picked, personColor],
  );
  const costSeries = costBy === 'model' ? costByModel : costByPerson;
  const costOption = useMemo(() => stackedBars(t, w.days, costSeries, money), [t, w, costSeries]);
  const hoursOption = useMemo(() => stackedBars(t, w.days, hoursByPerson, hours), [t, w, hoursByPerson]);
  const isMobile = useIsMobile();
  const calendarDays = isMobile ? 120 : 365;
  const calendarOpt = useMemo(
    () => calendarOption(t, calendarValues, todayKey(), calendarDays),
    [t, calendarValues, calendarDays],
  );
  const punchOption = useMemo(() => punchcardOption(t, punch), [t, punch]);
  const projectsOption = useMemo(() => horizontalBars(t, projects), [t, projects]);
  const errorsOption = useMemo(
    () => rateLine(t, w.days, 'Ошибки инструментов', quality.errors, colorAt(t, 5)),
    [t, w, quality],
  );
  const cacheOption = useMemo(
    () => rateLine(t, w.days, 'Попадание в кэш', cacheByDay, colorAt(t, 2)),
    [t, w, cacheByDay],
  );

  const hit = cacheHitRate(cur);
  const hitBefore = cacheHitRate(before);
  const errRate = ratio(cur.toolErrors, cur.tools);
  const errBefore = ratio(before.toolErrors, before.tools);
  const periodLabel = PERIODS.find((p) => p.value === period)?.label.toLowerCase() ?? '';
  const noPrompts = cur.prompts === 0 && cur.cost === 0;

  return (
    <div className="ts-root">
      <div className="ts-head">
        <div>
          <h1 className="ts-title">Статистика</h1>
          <p className="ts-sub">
            Claude Code и Codex на всех машинах команды · дни по Москве
            {generatedAt &&
              ` · обновлено в ${new Date(generatedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`}
          </p>
        </div>
        <button
          type="button"
          className="ts-icon-btn"
          onClick={reload}
          disabled={loading}
          title="Обновить"
          aria-label="Обновить статистику"
        >
          <RefreshCw className={loading ? 'ts-spin' : ''} />
        </button>
      </div>

      <div className="ts-filters">
        <Segmented label="Период" value={period} options={PERIODS} onChange={setPeriod} />
        <div className="ts-people" role="group" aria-label="Люди">
          <button
            type="button"
            className={`ts-chip${filters.people.length === 0 ? ' ts-chip-on' : ''}`}
            onClick={clearPeople}
          >
            Вся команда
          </button>
          {data.people.map((person) => (
            <button
              key={person}
              type="button"
              className={`ts-chip${filters.people.includes(person) ? ' ts-chip-on' : ''}`}
              aria-pressed={filters.people.includes(person)}
              onClick={() => togglePerson(person)}
            >
              <span className="ts-dot" style={{ background: personColor(person) }} />
              {personName(person)}
            </button>
          ))}
        </div>
        <Segmented label="Агент" value={provider} options={PROVIDERS} onChange={setProvider} />
      </div>

      {data.collecting.length > 0 && (
        <div className="ts-banner" role="status">
          Первый проход по истории ещё идёт:{' '}
          {data.collecting.map((c) => `${c.machine} — ${c.done} из ${c.total} файлов`).join(', ')}. Цифры
          дополнятся сами.
        </div>
      )}
      {data.unavailable.length > 0 && (
        <div className="ts-banner ts-banner-warn" role="status">
          Не ответили: {data.unavailable.join(', ')}. Их данных здесь нет.
        </div>
      )}

      {!comparable && (
        <p className="ts-note">
          Сравнение с прошлым периодом появится, когда истории станет больше выбранного периода: сейчас она
          начинается позже, чем прошлый период.
        </p>
      )}
      <div className="ts-tiles">
        <Tile
          label="Промпты"
          value={n0(cur.prompts)}
          delta={comparable ? change(cur.prompts, before.prompts) : null}
          sub={`${n0(cur.activeDays)} активных дн.`}
          hint="Сообщения, которые человек сам написал агенту. Служебные сообщения, уведомления и ответы субагентов не считаются. Сравнение — с предыдущими такими же днями."
        />
        <Tile
          label="Работа агентов"
          value={hours(cur.turnHours)}
          delta={comparable ? change(cur.turnHours, before.turnHours) : null}
          sub={
            cur.prompts
              ? `${((cur.turnHours * 60) / cur.prompts).toFixed(1).replace('.', ',')} мин на промпт`
              : undefined
          }
          hint="Сколько времени агенты работали над ответами: сумма длительностей ходов. Параллельные сессии складываются, поэтому часов может быть больше, чем в сутках."
        />
        <Tile
          label="Сессии"
          value={n0(sessionsIn(data, filters, w).length)}
          delta={null}
          sub={cur.prs ? `${n0(cur.prs)} MR привязано` : undefined}
          hint="Разговоры с агентом, в которых за период был промпт или ответ. Resume продолжает ту же сессию. MR — ссылки на merge request, которые Claude Code привязал к сессиям."
        />
        <Tile
          label="Стоимость по API"
          value={money(cur.cost)}
          delta={comparable ? change(cur.cost, before.cost) : null}
          inverse
          sub={cur.prompts ? `${money(cur.cost / cur.prompts)} на промпт` : undefined}
          hint="Сколько стоили бы эти токены по публичным ценам API Anthropic и OpenAI. Мы работаем по подписке и столько не платим: это мера нагрузки, а не счёт."
        />
        <Tile
          label="Попадание в кэш"
          value={pct(hit, 1)}
          delta={comparable ? (hit !== null && hitBefore !== null ? hit - hitBefore : null) : null}
          sub={`${tokens(cur.cacheRead)} из кэша`}
          hint="Доля входа, прочитанная из кэша промптов: чтение кэша / (новый вход + запись в кэш + чтение кэша). Проседает, когда контекст сбрасывается: смена модели, паузы дольше жизни кэша, компакция. Изменение — в процентных пунктах."
        />
        <Tile
          label="Ошибки инструментов"
          value={pct(errRate, 1)}
          delta={comparable ? (errRate !== null && errBefore !== null ? errRate - errBefore : null) : null}
          inverse
          sub={`${n0(cur.interrupts)} прерываний · ${n0(cur.denials)} отказов`}
          hint="Доля вызовов инструментов, вернувшихся с ошибкой. Прерывания — сколько раз человек остановил агента, отказы — сколько раз не разрешил действие. Изменение — в процентных пунктах."
        />
      </div>

      <div className="ts-grid">
        <Panel
          span={12}
          title="Календарь активности"
          sub={`${n0(yearPrompts)} промптов за год · ${yearActiveDays} активных дней · серия ${streak.current} дн., лучшая ${streak.best} дн.`}
          hint="Промпты по дням за последний год, независимо от выбранного периода. Оттенок — квартили: чем темнее, тем больше промптов в этот день относительно остальных дней."
        >
          <EChart option={calendarOpt} height={150} ariaLabel="Календарь активности за год" />
          <div className="ts-legend-ramp" aria-hidden="true">
            <span>Меньше</span>
            {t.ramp.map((c) => (
              <i key={c} style={{ background: c }} />
            ))}
            <span>Больше</span>
          </div>
        </Panel>

        <Panel span={8} title="Кто сколько промптит" sub={`Промпты по дням, ${periodLabel}`}>
          {noPrompts ? (
            <Empty height={300} />
          ) : (
            <EChart option={promptsOption} height={300} ariaLabel="Промпты по дням по людям" />
          )}
        </Panel>
        <Panel
          span={4}
          title="Команда"
          sub={periodLabel}
          hint="Сравнение за выбранный период. Стоимость — по ценам API, см. подсказку у плитки."
        >
          <ol className="ts-board">
            {board.map((row) => (
              <li key={row.person}>
                <div className="ts-board-top">
                  <span className="ts-board-name">
                    <span className="ts-dot" style={{ background: personColor(row.person) }} />
                    {personName(row.person)}
                  </span>
                  <strong>{n0(row.prompts)}</strong>
                </div>
                <div className="ts-meter">
                  <span
                    style={{
                      width: `${(row.prompts / boardMax) * 100}%`,
                      background: personColor(row.person),
                    }}
                  />
                </div>
                <div className="ts-board-meta">
                  <span>{row.activeDays} дн.</span>
                  <span>{hours(row.turnHours)} агентов</span>
                  <span>{row.sessions} сессий</span>
                </div>
                <div className="ts-board-meta">
                  <span>{money(row.cost)}</span>
                  <span>выход {tokens(row.output)}</span>
                  <span>кэш {pct(cacheHitRate(row), 1)}</span>
                </div>
              </li>
            ))}
            {board.length === 0 && <li className="ts-muted">Нет данных</li>}
          </ol>
        </Panel>

        <Panel
          span={8}
          title={costBy === 'model' ? 'Стоимость по моделям' : 'Стоимость по людям'}
          sub={`По ценам API, ${periodLabel}`}
          hint="Токены, умноженные на публичные цены моделей, с учётом цен записи и чтения кэша. По моделям: пять самых дорогих показаны отдельно, остальные сложены в «Остальное»."
        >
          <div className="ts-table-actions">
            <Segmented
              label="Разбивка стоимости"
              value={costBy}
              options={[
                { value: 'model', label: 'По моделям' },
                { value: 'person', label: 'По людям' },
              ]}
              onChange={setCostBy}
            />
          </div>
          {costSeries.length === 0 || cur.cost === 0 ? (
            <Empty height={300} />
          ) : (
            <EChart
              option={costOption}
              height={300}
              ariaLabel={costBy === 'model' ? 'Стоимость по моделям по дням' : 'Стоимость по людям по дням'}
            />
          )}
        </Panel>
        <Panel
          span={4}
          title="Токены"
          sub={periodLabel}
          hint="Вход — новые токены, которых не было в кэше. Запись и чтение кэша — контекст, который модель переиспользует между ответами; из-за него чтение кэша на порядки больше остального."
        >
          <dl className="ts-kv">
            <div>
              <dt>Ответов модели</dt>
              <dd>{n0(cur.calls)}</dd>
            </div>
            <div>
              <dt>Вход</dt>
              <dd>{tokens(cur.input)}</dd>
            </div>
            <div>
              <dt>Выход</dt>
              <dd>{tokens(cur.output)}</dd>
            </div>
            <div>
              <dt>Запись в кэш</dt>
              <dd>{tokens(cur.cacheWrite)}</dd>
            </div>
            <div>
              <dt>Чтение кэша</dt>
              <dd>{tokens(cur.cacheRead)}</dd>
            </div>
            <div>
              <dt>Выход на промпт</dt>
              <dd>{cur.prompts ? tokens(cur.output / cur.prompts) : '—'}</dd>
            </div>
          </dl>
          {board.length > 0 && (
            <table className="ts-table ts-mini">
              <thead>
                <tr>
                  <th>По людям</th>
                  <th className="ts-num">Выход</th>
                  <th className="ts-num">Из кэша</th>
                  <th className="ts-num">Стоимость</th>
                </tr>
              </thead>
              <tbody>
                {board.map((row) => (
                  <tr key={row.person}>
                    <td>
                      <span className="ts-person">
                        <span className="ts-dot" style={{ background: personColor(row.person) }} />
                        {personName(row.person)}
                      </span>
                    </td>
                    <td className="ts-num">{tokens(row.output)}</td>
                    <td className="ts-num">{tokens(row.cacheRead)}</td>
                    <td className="ts-num">{money(row.cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>

        <Panel span={6} title="Когда работаем" sub="Промпты по часам и дням недели, Москва">
          {noPrompts ? (
            <Empty height={230} />
          ) : (
            <EChart option={punchOption} height={230} ariaLabel="Промпты по часам и дням недели" />
          )}
        </Panel>
        <Panel
          span={6}
          title="Проекты"
          sub={`Стоимость по репозиториям, ${periodLabel}`}
          hint="Проект определяется по рабочему каталогу сессии: основная копия, worktree и каталог на другой машине сводятся к одному репозиторию."
        >
          {projects.length === 0 ? (
            <Empty height={230} />
          ) : (
            <EChart
              option={projectsOption}
              height={Math.max(160, projects.length * 26)}
              ariaLabel="Стоимость по проектам"
            />
          )}
        </Panel>

        <Panel
          span={12}
          title="Работа агентов"
          sub={`Часы работы над ответами по дням, ${periodLabel}`}
          hint="Сумма длительностей ходов агентов. Параллельные сессии складываются."
        >
          {cur.turnHours === 0 ? (
            <Empty height={240} />
          ) : (
            <EChart option={hoursOption} height={240} ariaLabel="Часы работы агентов по дням" />
          )}
        </Panel>

        <Panel
          span={6}
          title="Попадание в кэш"
          sub="По дням"
          hint="Чем выше, тем меньше контекста модель перечитывает заново."
        >
          {cacheByDay.every((v) => v === null) ? (
            <Empty height={200} />
          ) : (
            <EChart option={cacheOption} height={200} ariaLabel="Попадание в кэш по дням" />
          )}
        </Panel>
        <Panel
          span={6}
          title="Ошибки инструментов"
          sub="Доля вызовов с ошибкой по дням"
          hint="Всплеск обычно значит сломанное окружение: нет доступа, упал сервис, не тот каталог."
        >
          {quality.errors.every((v) => v === null) ? (
            <Empty height={200} />
          ) : (
            <EChart option={errorsOption} height={200} ariaLabel="Ошибки инструментов по дням" />
          )}
        </Panel>

        <Panel
          span={12}
          title="Задачи"
          sub="Номера TCK, EXP и OPS из веток и промптов сессий"
          hint="Сессия, в которой встречается несколько задач, засчитывается каждой из них, поэтому сумма по задачам может быть больше общей."
        >
          {tasks.length === 0 ? (
            <Empty height={80} text="За период в сессиях не встретилось номеров задач" />
          ) : (
            <div className="ts-table-wrap">
              <table className="ts-table">
                <thead>
                  <tr>
                    <th>Задача</th>
                    <th>Кто</th>
                    <th className="ts-num">Сессий</th>
                    <th className="ts-num">Промптов</th>
                    <th className="ts-num">Работа агентов</th>
                    <th className="ts-num">Стоимость</th>
                  </tr>
                </thead>
                <tbody>
                  {tasks.map((row) => (
                    <tr key={row.task}>
                      <td>
                        <a
                          href={issueUrlOf(row.task) ?? undefined}
                          target="_blank"
                          rel="noreferrer"
                          className="ts-link"
                        >
                          {row.task}
                        </a>
                      </td>
                      <td>
                        {row.people.map((p) => (
                          <span key={p} className="ts-person">
                            <span className="ts-dot" style={{ background: personColor(p) }} />
                            {personName(p)}
                          </span>
                        ))}
                      </td>
                      <td className="ts-num">{n0(row.sessions)}</td>
                      <td className="ts-num">{n0(row.prompts)}</td>
                      <td className="ts-num">{hours(row.turnHours)}</td>
                      <td className="ts-num">{money(row.cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel
          span={12}
          title="Сессии"
          sub="Самые нагруженные за период"
          hint="Заголовки чужих сессий скрыты: видны только цифры."
        >
          <div className="ts-table-actions">
            <Segmented
              label="Сортировка"
              value={sessionSort}
              options={[
                { value: 'cost', label: 'По стоимости' },
                { value: 'prompts', label: 'По промптам' },
                { value: 'end', label: 'Свежие' },
              ]}
              onChange={setSessionSort}
            />
          </div>
          {topSessions.length === 0 ? (
            <Empty height={80} />
          ) : (
            <div className="ts-table-wrap">
              <table className="ts-table">
                <thead>
                  <tr>
                    <th>Сессия</th>
                    <th>Кто</th>
                    <th>Проект</th>
                    <th>Модель</th>
                    <th className="ts-num">Промптов</th>
                    <th className="ts-num">Работа агента</th>
                    <th className="ts-num">Стоимость</th>
                  </tr>
                </thead>
                <tbody>
                  {topSessions.map((s: IPersonSession) => (
                    <tr key={`${s.person}:${s.id}`}>
                      <td className="ts-session">
                        {s.title ? (
                          <span title={s.title}>{s.title}</span>
                        ) : (
                          <span className="ts-muted">Сессия {genitive(s.person)}</span>
                        )}
                        <small>
                          {new Date(s.end * 1000).toLocaleString('ru-RU', {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}{' '}
                          · {s.machineName}
                          {s.tasks.length ? ` · ${s.tasks.slice(0, 3).join(', ')}` : ''}
                          {s.subagentCost > 0 ? ` · субагенты ${pct(s.subagentCost / s.cost)}` : ''}
                        </small>
                      </td>
                      <td>
                        <span className="ts-person">
                          <span className="ts-dot" style={{ background: personColor(s.person) }} />
                          {personName(s.person)}
                        </span>
                      </td>
                      <td>{s.project ?? '—'}</td>
                      <td>{s.model ? modelName(s.model) : '—'}</td>
                      <td className="ts-num">{n0(s.prompts)}</td>
                      <td className="ts-num">{hours(s.turnMs / 3_600_000)}</td>
                      <td className="ts-num">{money(s.cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
};

export default StatsView;
