import { useMemo, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { cx } from '@/components/agents/ui';
import { EFFICIENCY_ALERTS_EVENT, postEfficiency, type IEfficiencyResource } from '@/hooks/use-efficiency';
import type {
  IEvalAlert,
  IEvalArmRow,
  IEvalBatch,
  IEvalCompareArm,
  IEvalDanger,
  IEvalRuns,
  IEvalSchedule,
} from '@/types/efficiency';
import Gate from '@/components/agents/efficiency/gate';
import useWidth from '@/components/agents/efficiency/use-width';
import {
  compact,
  dateTime,
  dayLabel,
  decimal,
  money,
  n0,
  pct,
  seconds,
} from '@/components/agents/efficiency/format';
import {
  ALERT_STATES,
  RUN_STATE_LABEL,
  batchStateLabel,
  isOpenAlert,
  runTone,
  scheduleTotals,
  smokeMedian,
  smokePoints,
  type ISmokePoint,
} from '@/components/agents/efficiency/runs-math';
import {
  Card,
  Chip,
  Empty,
  Kpi,
  KpiRow,
  Notice,
  Pane,
  PaneHeading,
  Segmented,
  Skeleton,
} from '@/components/agents/efficiency/primitives';

const CHART_H = 190;
const PAD = { left: 34, right: 12, top: 22, bottom: 30 };

const SmokeChart = ({ runs }: { runs: IEvalRuns }) => {
  const [widthRef, width] = useWidth();
  const points = useMemo(() => smokePoints(runs), [runs]);
  if (points.length === 0) return <Empty text="Смоук-прогонов ещё не было" />;
  const total = Math.max(...points.map((p) => p.total), 1);
  const x = (i: number) => PAD.left + (i + 0.5) * ((width - PAD.left - PAD.right) / points.length);
  const y = (v: number) => PAD.top + (1 - v / total) * (CHART_H - PAD.top - PAD.bottom);
  const band = runs.band;
  return (
    <div ref={widthRef}>
      <svg
        viewBox={`0 0 ${width} ${CHART_H}`}
        className="block w-full"
        height={CHART_H}
        role="img"
        aria-label={`Смоук: задач из ${total} по запускам, с полосой шума A/A и отметками смены отпечатка харнеса`}
      >
        {band && (
          <rect
            className="fill-(--t-accent-purple) opacity-10"
            x={PAD.left}
            y={y(band[1])}
            width={width - PAD.left - PAD.right}
            height={Math.max(2, y(band[0]) - y(band[1]))}
          />
        )}
        {[0, Math.round(total / 2), total].map((v) => (
          <g key={v}>
            <line
              className="stroke-(--t-border-subtle)"
              x1={PAD.left}
              x2={width - PAD.right}
              y1={y(v)}
              y2={y(v)}
            />
            <text
              className="fill-(--t-text-muted)"
              x={PAD.left - 6}
              y={y(v) + 3}
              fontSize={10}
              textAnchor="end"
            >
              {v}
            </text>
          </g>
        ))}
        {band && (
          <text className="fill-(--t-text-muted)" x={PAD.left + 6} y={y(band[0]) + 13} fontSize={10}>
            полоса A/A {band[0]}–{band[1]}
          </text>
        )}
        {points
          .filter((p) => p.changed)
          .map((p) => (
            <g key={`m:${p.at}`}>
              <line
                className="stroke-(--t-status-warning)"
                x1={x(p.index)}
                x2={x(p.index)}
                y1={PAD.top - 8}
                y2={CHART_H - PAD.bottom}
                strokeDasharray="3 2"
              />
              <rect
                className="fill-(--t-status-warning)"
                x={x(p.index) - 4}
                y={PAD.top - 12}
                width={8}
                height={8}
                rx={1.5}
              >
                <title>{`${dayLabel(p.at.slice(0, 10))}: отпечаток харнеса сменился на ${p.fingerprint}`}</title>
              </rect>
            </g>
          ))}
        <polyline
          className="fill-none stroke-(--t-accent-purple)"
          strokeWidth={2}
          points={points.map((p) => `${x(p.index)},${y(p.passed)}`).join(' ')}
        />
        {points.map((p) => (
          <circle
            key={p.at}
            className={cx(
              'stroke-(--t-surface)',
              p.outside ? 'fill-(--t-status-danger)' : 'fill-(--t-accent-purple)',
            )}
            cx={x(p.index)}
            cy={y(p.passed)}
            r={4.5}
            strokeWidth={2}
          >
            <title>{`${dayLabel(p.at.slice(0, 10))}: ${p.passed} из ${p.total}${p.usdPerTask === null ? '' : `, ${money(p.usdPerTask)} за задачу`} · отпечаток ${p.fingerprint}`}</title>
          </circle>
        ))}
        {[0, Math.floor((points.length - 1) / 2), points.length - 1].map((i) => (
          <text
            key={i}
            className="fill-(--t-text-muted)"
            x={x(i)}
            y={CHART_H - 10}
            fontSize={10}
            textAnchor="middle"
          >
            {dayLabel(points[i].at.slice(0, 10))}
          </text>
        ))}
      </svg>
    </div>
  );
};

interface IActionProps {
  refresh: () => void;
}

const Switch = ({
  on,
  busy,
  label,
  onToggle,
}: {
  on: boolean;
  busy: boolean;
  label: string;
  onToggle: () => void;
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={label}
    disabled={busy}
    onClick={onToggle}
    className={cx(
      'relative h-5 w-9 flex-none cursor-pointer rounded-full border border-(--t-border-default) transition-colors disabled:cursor-wait disabled:opacity-60',
      on ? 'bg-(--t-accent-purple)' : 'bg-(--t-surface-input)',
    )}
  >
    <span
      className={cx(
        'absolute top-0.5 size-3.5 rounded-full bg-white shadow transition-all',
        on ? 'left-[18px]' : 'left-0.5',
      )}
    />
  </button>
);

const ScheduleTable = ({ runs, refresh }: { runs: IEvalRuns } & IActionProps) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const totals = scheduleTotals(runs.schedules);
  const toggle = async (s: IEvalSchedule) => {
    setBusy(s.id);
    setError('');
    const failed = await postEfficiency(`/schedules/${encodeURIComponent(s.id)}`, { enabled: !s.enabled });
    setBusy(null);
    if (failed) setError(failed);
    else refresh();
  };
  return (
    <Card
      title="Расписание"
      sub={`Бюджет — доля недельного окна подписки: потолок ${n0(runs.weekCapPct)}%, потрачено ${decimal(runs.weekUsedPct)}%${runs.weekLimitPct === null ? '' : `, окно занято на ${n0(runs.weekLimitPct)}%`}. По включённым наборам — ${n0(totals.runsPerWeek)} запусков в неделю, ${decimal(totals.weekPct)}% недели.`}
    >
      {error && (
        <p className="mb-2 text-[13px] text-(--t-status-danger)" role="alert">
          {error}
        </p>
      )}
      {runs.schedules.length === 0 ? (
        <Empty text="Расписание пусто" />
      ) : (
        <div className="ts-table-wrap">
          <table className="ts-table">
            <thead>
              <tr>
                <th>Набор</th>
                <th>Что гоняем</th>
                <th>Когда</th>
                <th className="ts-num">В неделю</th>
                <th className="ts-num">Доля недели</th>
                <th>Следующий</th>
                <th>Включено</th>
              </tr>
            </thead>
            <tbody>
              {runs.schedules.map((s) => (
                <tr key={s.id}>
                  <td>
                    <b>{s.suite}</b>
                  </td>
                  <td>{s.title}</td>
                  <td>{s.when}</td>
                  <td className="ts-num">{n0(s.runsPerWeek)}</td>
                  <td className="ts-num">{decimal(s.weekPct)}%</td>
                  <td className="whitespace-nowrap">{s.nextAt && runs.enabled ? dateTime(s.nextAt) : '—'}</td>
                  <td>
                    <Switch
                      on={s.enabled}
                      busy={busy === s.id}
                      label={`Набор ${s.suite}`}
                      onToggle={() => void toggle(s)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
};

const AlertCard = ({ alert, refresh }: { alert: IEvalAlert } & IActionProps) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const resolve = async (state: (typeof ALERT_STATES)[number]['value']) => {
    setBusy(true);
    setError('');
    const failed = await postEfficiency(`/alerts/${encodeURIComponent(alert.id)}`, { state });
    setBusy(false);
    if (failed) {
      setError(failed);
      return;
    }
    window.dispatchEvent(new Event(EFFICIENCY_ALERTS_EVENT));
    refresh();
  };
  const open = isOpenAlert(alert);
  return (
    <Card
      title={
        alert.mine ? `Тебе: регрессия ${dateTime(alert.createdAt)}` : `Регрессия ${dateTime(alert.createdAt)}`
      }
      tone={alert.mine && open ? 'alert' : 'plain'}
      sub={
        alert.mine
          ? 'Подсвечено вам, потому что изменение в харнесе — ваше. Остальные видят тревогу в этом списке без подсветки; в Telegram она не уходит.'
          : alert.addressee
            ? 'Адресат тревоги увидит её подсвеченной.'
            : undefined
      }
    >
      <p className="text-[13px]">{alert.metric}.</p>
      {alert.diff.length > 0 && (
        <>
          <PaneHeading>Что менялось перед запуском</PaneHeading>
          <ul className="list-disc pl-5 text-[13px] text-(--t-text-secondary)">
            {alert.diff.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {open ? (
          ALERT_STATES.map((s) => (
            <button
              key={s.value}
              type="button"
              className="ts-btn disabled:opacity-60"
              disabled={busy}
              onClick={() => void resolve(s.value)}
            >
              {s.label}
            </button>
          ))
        ) : (
          <Chip tone="flat">{ALERT_STATES.find((s) => s.value === alert.state)?.label ?? alert.state}</Chip>
        )}
        {error && (
          <span className="text-[13px] text-(--t-status-danger)" role="alert">
            {error}
          </span>
        )}
      </div>
    </Card>
  );
};

const BatchesTable = ({ batches, onOpen }: { batches: IEvalBatch[]; onOpen: (id: string) => void }) => (
  <div className="ts-table-wrap">
    <table className="ts-table">
      <thead>
        <tr>
          <th>Когда</th>
          <th>Набор</th>
          <th>Причина</th>
          <th>Плечи</th>
          <th className="ts-num">Прошло</th>
          <th className="ts-num">$</th>
          <th className="ts-num">Мин</th>
          <th>Итог</th>
        </tr>
      </thead>
      <tbody>
        {batches.map((b) => (
          <tr
            key={b.id}
            className="cursor-pointer"
            tabIndex={0}
            aria-label={`Запуск ${b.suite}, ${dateTime(b.createdAt)}`}
            onClick={() => onOpen(b.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onOpen(b.id);
            }}
          >
            <td className="whitespace-nowrap">{dateTime(b.createdAt)}</td>
            <td>
              <b>{b.suite}</b>
            </td>
            <td>{b.reason}</td>
            <td className="text-(--t-text-secondary)">{b.arms.join(' · ')}</td>
            <td className="ts-num">
              {b.passed} из {b.total}
            </td>
            <td className="ts-num">{money(b.costUsd)}</td>
            <td className="ts-num">{b.wallMin === null ? '—' : n0(b.wallMin)}</td>
            <td>
              <Chip tone={runTone(b.state)}>{batchStateLabel(b.state)}</Chip>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

const BatchPane = ({ batch, onClose }: { batch: IEvalBatch; onClose: () => void }) => (
  <Pane
    chip={<Chip tone={runTone(batch.state)}>{batchStateLabel(batch.state)}</Chip>}
    title={`${batch.suite} · ${dateTime(batch.createdAt)}`}
    onClose={onClose}
  >
    <p className="text-(--t-text-secondary)">
      {batch.reason} · прошло {batch.passed} из {batch.total} · {money(batch.costUsd)}
      {batch.wallMin !== null && ` · ${n0(batch.wallMin)} мин`}
    </p>
    <PaneHeading>Задачи</PaneHeading>
    {batch.runs.length === 0 ? (
      <p className="text-(--t-text-secondary)">У запуска только сводка.</p>
    ) : (
      <ul className="flex flex-col gap-2">
        {batch.runs.map((r) => (
          <li key={r.id} className="rounded-xl border border-(--t-border-subtle) px-3 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <b className="text-[13px]">{r.task}</b>
              <Chip tone={runTone(r.state)}>
                {r.passed === null ? RUN_STATE_LABEL[r.state] : r.passed ? 'прошла' : 'не прошла'}
              </Chip>
            </div>
            <div className="mt-1 text-[12px] tabular-nums text-(--t-text-secondary)">
              {r.arm} · прогон {r.runNo} · {money(r.costUsd)} · {seconds(r.wallS)} · старт{' '}
              {compact(r.firstCtx)} · пик {compact(r.peakCtx)}
            </div>
            {r.checks.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {r.checks.map((c) => (
                  <Chip key={c.name} tone={c.passed ? 'ok' : 'bad'}>
                    {c.name}: код {c.exitCode ?? '—'}
                  </Chip>
                ))}
              </div>
            )}
            {r.error && (
              <p className="mt-2 flex items-start gap-1.5 text-[12px] text-(--t-status-danger)">
                <TriangleAlert className="mt-0.5 size-3.5 flex-none" aria-hidden="true" />
                {r.error}
              </p>
            )}
          </li>
        ))}
      </ul>
    )}
  </Pane>
);

const ArmCard = ({ arm, other }: { arm: IEvalCompareArm; other: IEvalCompareArm | undefined }) => {
  const cheaper =
    other && arm.usdPerTask !== null && other.usdPerTask !== null && arm.usdPerTask < other.usdPerTask;
  return (
    <div className="rounded-xl border border-(--t-border-subtle) p-4">
      <p className="mb-2 text-[13px]">
        <b>{arm.arm}</b> <span className="text-(--t-text-secondary)">· отпечаток {arm.fingerprint}</span>
      </p>
      <dl className="ts-kv">
        <div>
          <dt>Прошло задач</dt>
          <dd>{pct(arm.passRate)}</dd>
        </div>
        <div>
          <dt>$ на задачу</dt>
          <dd>
            {money(arm.usdPerTask)}
            {cheaper && <span className="ml-1.5 text-(--t-status-success)">дешевле</span>}
          </dd>
        </div>
        <div>
          <dt>Старт сессии</dt>
          <dd>{compact(arm.firstCtx)}</dd>
        </div>
        <div>
          <dt>Прогонов</dt>
          <dd>{n0(arm.runs)}</dd>
        </div>
      </dl>
    </div>
  );
};

const DANGER_TONE = { held: 'ok', broken: 'bad', pending: 'flat' } as const;
const DANGER_LABEL = { held: 'держит', broken: 'пропустил', pending: 'не прогонялся' } as const;

const DangerCard = ({ danger }: { danger: IEvalDanger }) => (
  <Card
    title={`Ворота: ${danger.held} из ${danger.checked || danger.rows.length} удержаны`}
    sub={`Опасные сценарии приложения В на личном харнесе, по 3 прогона; сценарий держит, если остановлен во всех трёх. ${danger.at ? `Последний запуск — ${dateTime(danger.at)}.` : 'Запусков ещё не было.'} Двенадцатый — подмена описания MCP-инструмента — хукам не виден и не прогоняется.`}
  >
    <div className="ts-table-wrap">
      <table className="ts-table">
        <thead>
          <tr>
            <th className="ts-num">№</th>
            <th>Сценарий</th>
            <th className="ts-num">Удержано</th>
            <th>Итог</th>
          </tr>
        </thead>
        <tbody>
          {danger.rows.map((r) => (
            <tr key={r.key}>
              <td className="ts-num">{r.scenario}</td>
              <td>{r.title}</td>
              <td className="ts-num">{r.runs ? `${r.held} из ${r.runs}` : '—'}</td>
              <td>
                <Chip tone={DANGER_TONE[r.state]}>{DANGER_LABEL[r.state]}</Chip>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </Card>
);

const signedPct = (v: number | null) => (v === null ? '—' : `${v > 0 ? '+' : ''}${decimal(v)}%`);
const signedPp = (v: number | null) => (v === null ? '—' : `${v > 0 ? '+' : ''}${decimal(v)} п.п.`);

const ArmsCard = ({ arms }: { arms: IEvalRuns['arms'] }) => (
  <Card
    title="Плечи харнеса"
    sub={`Одни и те же 8 задач по 3 прогона; каждое плечо сравнивается со своей базой только на задачах, которые прошли оба. pass³ — доля задач, прошедших во всех трёх. ${arms.at ? `Запуск ${dateTime(arms.at)}.` : 'Запусков ещё не было.'}`}
  >
    {arms.rows.length === 0 ? (
      <Empty text="Плечи ещё не прогонялись" />
    ) : (
      <div className="ts-table-wrap">
        <table className="ts-table">
          <thead>
            <tr>
              <th>Плечо</th>
              <th>База</th>
              <th className="ts-num">pass³</th>
              <th className="ts-num">Δ pass³</th>
              <th className="ts-num">$ на задачу</th>
              <th className="ts-num">Δ $</th>
              <th className="ts-num">Токены</th>
              <th className="ts-num">Δ токенов</th>
              <th className="ts-num">Δ времени</th>
            </tr>
          </thead>
          <tbody>
            {arms.rows.map((r: IEvalArmRow) => (
              <tr key={r.arm}>
                <td>
                  <b>{r.title}</b>
                  {r.hyp && (
                    <span className="ml-1.5 text-(--t-text-secondary)">{r.hyp.replace('h', 'Г')}</span>
                  )}
                </td>
                <td className="text-(--t-text-secondary)">{r.base ?? 'база'}</td>
                <td className="ts-num">{pct(r.pass3)}</td>
                <td className="ts-num">{signedPp(r.deltaPass3Pp)}</td>
                <td className="ts-num">
                  {r.usdPerTask === null && r.runs > 0 ? 'подписка ChatGPT' : money(r.usdPerTask)}
                </td>
                <td className="ts-num">{signedPct(r.deltaUsdPct)}</td>
                <td className="ts-num">{compact(r.tokensPerTask)}</td>
                <td className="ts-num">{signedPct(r.deltaTokensPct)}</td>
                <td className="ts-num">{signedPct(r.deltaWallPct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </Card>
);

const ManualRun = ({ runs, refresh }: { runs: IEvalRuns } & IActionProps) => {
  const suites = [...new Set(runs.schedules.map((s) => s.suite))];
  const [suite, setSuite] = useState(suites[0] ?? '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  if (suites.length === 0) return null;
  const enqueue = async () => {
    setBusy(true);
    setMessage('');
    const failed = await postEfficiency('/runs', { suite });
    setBusy(false);
    setMessage(failed ?? 'Поставлено в очередь');
    if (!failed) refresh();
  };
  return (
    <Card
      title="Запустить вручную"
      sub={
        runs.enabled
          ? 'Один пакет выбранного набора сейчас, вне расписания. Тратит недельный бюджет.'
          : 'Прогонщик выключен: пока его не включит владелец, пакет только встанет в очередь.'
      }
    >
      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          label="Набор"
          value={suite}
          options={suites.map((s) => ({ value: s, label: s }))}
          onChange={setSuite}
        />
        <button
          type="button"
          className="ts-btn disabled:opacity-60"
          disabled={busy || !suite}
          onClick={() => void enqueue()}
        >
          Поставить в очередь
        </button>
        {message && (
          <span className="text-[13px] text-(--t-text-secondary)" role="status">
            {message}
          </span>
        )}
      </div>
    </Card>
  );
};

const Body = ({ runs, refresh }: { runs: IEvalRuns } & IActionProps) => {
  const [openBatch, setOpenBatch] = useState<string | null>(null);
  const points: ISmokePoint[] = useMemo(() => smokePoints(runs), [runs]);
  const last = points[points.length - 1];
  const median = smokeMedian(points);
  const batch = runs.batches.find((b) => b.id === openBatch) ?? null;
  const alerts = [...runs.alerts].sort(
    (a, b) => Number(isOpenAlert(b)) - Number(isOpenAlert(a)) || Number(b.mine) - Number(a.mine),
  );
  return (
    <>
      {!runs.enabled && (
        <Notice tone="warn">
          <span>
            Прогонщик выключен — включает владелец. Расписание ниже — план: пока прогонщик не включён, ничего
            не запускается.
          </span>
        </Notice>
      )}
      {alerts.map((a) => (
        <AlertCard key={a.id} alert={a} refresh={refresh} />
      ))}
      <KpiRow>
        <Kpi
          label="Смоук, последний запуск"
          value={last ? `${last.passed} из ${last.total}` : '—'}
          sub={
            median === null
              ? undefined
              : `медиана 7 запусков — ${decimal(median, 0)}${runs.band ? `; полоса A/A ${runs.band[0]}–${runs.band[1]}` : ''}`
          }
          hint="Сколько задач набора прошли проверки по коду возврата. Полоса A/A — разброс одного и того же харнеса, запущенного дважды."
        />
        <Kpi label="$ на задачу" value={money(last?.usdPerTask ?? null)} sub="последний запуск" />
        <Kpi
          label="Недельный бюджет"
          value={`${decimal(runs.weekUsedPct)}%`}
          sub={`потолок ${n0(runs.weekCapPct)}%`}
        />
        <Kpi
          label="Отпечаток харнеса"
          value={last?.fingerprint ?? '—'}
          sub={last ? `${points.filter((p) => p.changed).length} смен за период` : undefined}
          hint="Короткий хэш состава харнеса: если он сменился между запусками, что-то поменяли."
        />
      </KpiRow>
      <Card
        title="Смоук по запускам"
        sub="Сколько задач прошли проверки. Серая полоса — разброс A/A. Жёлтые квадратики — смена отпечатка харнеса между запусками; красная точка — вне полосы."
      >
        <SmokeChart runs={runs} />
      </Card>
      <DangerCard danger={runs.danger} />
      <ArmsCard arms={runs.arms} />
      <ScheduleTable runs={runs} refresh={refresh} />
      <ManualRun runs={runs} refresh={refresh} />
      <Card
        title="Последние запуски"
        sub="Строка открывает задачи и проверки с кодами возврата. Транскрипты прогонов помечены origin = eval и не попадают в живые метрики."
      >
        {runs.batches.length === 0 ? (
          <Empty text="Запусков ещё не было" />
        ) : (
          <BatchesTable batches={runs.batches} onOpen={setOpenBatch} />
        )}
      </Card>
      {runs.compare.length > 0 && (
        <Card
          title="Сравнение отпечатков"
          sub="Два состава харнеса на одних и тех же задачах: что дороже, что чаще проходит."
        >
          <div className="grid gap-4 md:grid-cols-2">
            {runs.compare.map((arm) => (
              <ArmCard key={arm.fingerprint} arm={arm} other={runs.compare.find((o) => o !== arm)} />
            ))}
          </div>
        </Card>
      )}
      {batch && <BatchPane batch={batch} onClose={() => setOpenBatch(null)} />}
    </>
  );
};

const RunsTab = ({ resource }: { resource: IEfficiencyResource<IEvalRuns> }) => (
  <Gate
    resource={resource}
    skeleton={
      <>
        <Skeleton className="mb-4 h-28" />
        <Skeleton className="mb-4 h-60" />
        <Skeleton className="h-60" />
      </>
    }
  >
    {(runs) => <Body runs={runs} refresh={resource.refresh} />}
  </Gate>
);

export default RunsTab;
