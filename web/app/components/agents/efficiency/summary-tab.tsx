import { useState } from 'react';
import { ArrowDownRight, ArrowUpRight, ChevronRight, Minus } from 'lucide-react';
import { cx } from '@/components/agents/ui';
import { useEfficiency } from '@/hooks/use-efficiency';
import type {
  IEffSummary,
  IEffSummaryChange,
  IEffSummaryMetric,
  TEffScope,
  TEffSummaryTab,
} from '@/types/efficiency';
import { compact, dateTime, decimal, minutes, money, n0, pct } from '@/components/agents/efficiency/format';
import { Card, Chip, Empty, Skeleton } from '@/components/agents/efficiency/primitives';
import Gate from '@/components/agents/efficiency/gate';
import PulseCard from '@/components/agents/efficiency/pulse-card';

interface ISummaryProps {
  scope: TEffScope;
  onOpen: (tab: TEffSummaryTab, id?: string) => void;
}

const value = (v: number | null, unit: IEffSummaryMetric['unit']) => {
  if (unit === 'usd') return money(v);
  if (unit === 'pct') return pct(v, 1);
  if (unit === 'tokens') return compact(v);
  if (unit === 'min') return minutes(v);
  return n0(v);
};

const targetText = (metric: IEffSummaryMetric) => {
  if (metric.target === null) return 'цели нет';
  if (metric.unit === 'count') return 'цель — все';
  return `цель ${metric.better === 'down' ? '≤' : '≥'} ${value(metric.target, metric.unit)}`;
};

const VERDICT: Record<IEffSummaryMetric['verdict'], { label: string; tone: 'ok' | 'bad' | 'flat' }> = {
  good: { label: 'в норме', tone: 'ok' },
  bad: { label: 'хуже цели', tone: 'bad' },
  flat: { label: 'без цели', tone: 'flat' },
  nodata: { label: 'нет данных', tone: 'flat' },
};

const Trend = ({ metric }: { metric: IEffSummaryMetric }) => {
  if (metric.trendPct === null)
    return <span className="text-(--t-text-muted)">неделю назад не с чем сравнить</span>;
  if (Math.abs(metric.trendPct) < 5)
    return (
      <span className="inline-flex items-center gap-1 text-(--t-text-secondary)">
        <Minus className="size-3.5" aria-hidden="true" />
        как неделю назад
      </span>
    );
  const up = metric.trendPct > 0;
  const good = up === (metric.better === 'up');
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1',
        good ? 'text-(--t-status-success)' : 'text-(--t-status-danger)',
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {up ? '+' : ''}
      {decimal(metric.trendPct, 0)}% за неделю · {good ? 'лучше' : 'хуже'}
    </span>
  );
};

const MetricRow = ({ metric, onOpen }: { metric: IEffSummaryMetric; onOpen: ISummaryProps['onOpen'] }) => {
  const [open, setOpen] = useState(false);
  const verdict = VERDICT[metric.verdict];
  return (
    <li className="border-b border-(--t-border-subtle) py-3.5 last:border-b-0">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 flex-1 basis-72">
          <button
            type="button"
            className="text-left text-[14px] font-semibold hover:underline"
            onClick={() => onOpen(metric.link.tab, metric.link.id)}
          >
            {metric.title}
          </button>
          <p className="mt-0.5 text-[13px] text-(--t-text-secondary)">{metric.what}</p>
          <button
            type="button"
            className="mt-1 text-[12px] text-(--t-text-muted) hover:text-(--t-text-secondary)"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? 'Скрыть, как считается' : 'Как считается'}
          </button>
          {open && <p className="mt-1 text-[12px] text-(--t-text-muted)">{metric.how}</p>}
        </div>
        <div className="flex min-w-[11rem] flex-col items-end gap-1 text-right">
          <div className="flex items-center gap-2">
            <span className="text-[22px] font-semibold tabular-nums leading-none">
              {metric.unit === 'count' && metric.target !== null && metric.value !== null
                ? `${n0(metric.value)} из ${n0(metric.target)}`
                : value(metric.value, metric.unit)}
            </span>
            <Chip tone={verdict.tone}>{verdict.label}</Chip>
          </div>
          <span className="text-[12px] tabular-nums text-(--t-text-secondary)">{targetText(metric)}</span>
          <span className="text-[12px] tabular-nums">
            <Trend metric={metric} />
          </span>
        </div>
      </div>
    </li>
  );
};

const EFFECT_LABEL = { better: 'лучше', worse: 'хуже', noise: 'шум', early: 'рано судить' } as const;
const EFFECT_TONE = { better: 'ok', worse: 'bad', noise: 'flat', early: 'flat' } as const;

const ChangeRow = ({ change }: { change: IEffSummaryChange }) => (
  <li className="border-b border-(--t-border-subtle) py-3 last:border-b-0">
    <p className="text-[13px]">
      <span className="tabular-nums text-(--t-text-secondary)">{dateTime(change.at)}</span> ·{' '}
      <b>{change.title}</b>
    </p>
    <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-[12px] tabular-nums text-(--t-text-secondary)">
      {change.effects.map((e) => (
        <span key={e.title} className="inline-flex items-center gap-1.5">
          {e.title}: {value(e.before, e.unit)} → {value(e.after, e.unit)}
          <Chip tone={EFFECT_TONE[e.verdict]}>{EFFECT_LABEL[e.verdict]}</Chip>
        </span>
      ))}
    </div>
  </li>
);

const Body = ({
  data,
  onOpen,
  scope,
}: {
  data: IEffSummary;
  onOpen: ISummaryProps['onOpen'];
  scope: TEffScope;
}) => {
  const bad = data.metrics.filter((m) => m.verdict === 'bad').length;
  return (
    <>
      <section className="ts-panel mb-4">
        <p className="text-[15px] leading-relaxed">
          За {n0(Math.round((Date.parse(data.to) - Date.parse(data.from)) / 86_400_000) + 1)} дней —{' '}
          <b className="tabular-nums">{money(data.totals.costUsd)}</b> в ценах API,{' '}
          <b className="tabular-nums">{n0(data.totals.sessions)}</b> сессий,{' '}
          <b className="tabular-nums">{n0(data.totals.mrs)}</b> смёрженных MR:{' '}
          <b className="tabular-nums">{money(data.totals.usdPerMr)}</b> за MR.
          {data.totals.readingShare !== null && (
            <>
              {' '}
              Больше всего контекста съедает чтение кода —{' '}
              <b className="tabular-nums">{pct(data.totals.readingShare)}</b> всего перечитанного.
            </>
          )}
        </p>
        <p className="mt-1.5 text-[13px] text-(--t-text-secondary)">
          {bad ? `${bad} из ${data.metrics.length} метрик хуже цели` : 'Все метрики с целью в норме'} ·
          последние 7 дней против предыдущих 7 · обновлено {dateTime(data.scannedAt)}
        </p>
      </section>

      {scope === 'me' && <PulseCard />}

      <Card
        title="Что чинить первым"
        sub="Сначала то, что стоит денег и контекста, потом надёжность, потом процесс. У каждой проблемы — доказательство и один шаг."
      >
        {data.fixes.length === 0 ? (
          <Empty text="Всё, что меряется, в пределах целей" />
        ) : (
          <ol className="flex flex-col">
            {data.fixes.map((f, i) => (
              <li key={f.id} className="flex gap-3 border-b border-(--t-border-subtle) py-3 last:border-b-0">
                <span className="mt-0.5 w-5 flex-none text-right text-[13px] tabular-nums text-(--t-text-muted)">
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-semibold">{f.title}</p>
                  <p className="mt-0.5 text-[13px] text-(--t-text-secondary)">{f.evidence}</p>
                  <p className="mt-1 text-[13px]">
                    <span className="text-(--t-text-secondary)">Сделать: </span>
                    {f.action}
                  </p>
                </div>
                <button
                  type="button"
                  className="flex-none self-center text-(--t-text-muted) hover:text-(--t-text)"
                  aria-label={`Подробнее: ${f.title}`}
                  onClick={() => onOpen(f.link.tab, f.link.id)}
                >
                  <ChevronRight className="size-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ol>
        )}
      </Card>

      <Card
        title="Состояние"
        sub="Восемь чисел, по которым видно, хорошо ли работает харнес. Название открывает подробный экран."
      >
        <ul>
          {data.metrics.map((m) => (
            <MetricRow key={m.id} metric={m} onOpen={onOpen} />
          ))}
        </ul>
      </Card>

      <Card
        title="Что поменяли → что сдвинулось"
        sub="Неделя до изменения против недели после. Меньше трёх рабочих дней после — рано судить; разница до 10% — шум."
      >
        {data.changes.length === 0 ? (
          <Empty text="Изменений харнеса за период нет" />
        ) : (
          <ul>
            {data.changes.map((c) => (
              <ChangeRow key={`${c.at}-${c.title}`} change={c} />
            ))}
          </ul>
        )}
      </Card>
    </>
  );
};

const SummaryTab = ({ scope, onOpen }: ISummaryProps) => {
  const summary = useEfficiency<IEffSummary>(`/summary?scope=${scope}`);
  return (
    <Gate
      resource={summary}
      skeleton={
        <div className="flex flex-col gap-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-72" />
          <Skeleton className="h-96" />
        </div>
      }
    >
      {(data) => <Body data={data} onOpen={onOpen} scope={scope} />}
    </Gate>
  );
};

export default SummaryTab;
