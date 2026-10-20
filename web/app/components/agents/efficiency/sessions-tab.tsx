import { useMemo, useState } from 'react';
import { useEfficiency } from '@/hooks/use-efficiency';
import type { IEffMe, IEffSession } from '@/types/efficiency';
import Gate from '@/components/agents/efficiency/gate';
import {
  compact,
  dateTime,
  decimal,
  minutes,
  money,
  n0,
  pct,
  shortDay,
} from '@/components/agents/efficiency/format';
import {
  cardioPath,
  sessionDuration,
  sortSessions,
  type TSessionSort,
} from '@/components/agents/efficiency/sessions-math';
import {
  Card,
  Chip,
  Empty,
  Kpi,
  KpiRow,
  Segmented,
  Skeleton,
} from '@/components/agents/efficiency/primitives';
import { CHANNEL_LABEL } from '@/components/agents/efficiency/changes-tab';

const SORTS: { value: TSessionSort; label: string }[] = [
  { value: 'cost', label: 'Дорогие' },
  { value: 'mrs', label: 'Больше MR' },
  { value: 'date', label: 'Новые' },
];
const CARDIO_W = 600;
const CARDIO_H = 44;

const Cardiogram = ({ session }: { session: IEffSession }) => {
  const path = cardioPath(session.cardio, CARDIO_W, CARDIO_H);
  if (!path) return <span className="text-[12px] text-(--t-text-muted)">мало вызовов для кардиограммы</span>;
  return (
    <svg
      viewBox={`0 0 ${CARDIO_W} ${CARDIO_H}`}
      preserveAspectRatio="none"
      className="h-11 w-full"
      role="img"
      aria-label={`Контекст по ходу сессии: пик ${compact(session.peakCtx)}, выше 250K — ${pct(session.over250kShare)} перечитанного`}
    >
      <path className="fill-(--t-status-danger) opacity-30" d={path.over} />
      <line
        className="stroke-(--t-status-danger)"
        x1={0}
        x2={CARDIO_W}
        y1={path.limitY}
        y2={path.limitY}
        strokeDasharray="3 3"
        vectorEffect="non-scaling-stroke"
      />
      <path
        className="fill-none stroke-(--t-accent-purple)"
        d={path.line}
        strokeWidth={1.5}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
};

const SessionRow = ({ s }: { s: IEffSession }) => {
  const hours = sessionDuration(s);
  return (
    <li className="grid gap-x-4 gap-y-1 border-t border-(--t-border-subtle) py-3 first:border-t-0 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_150px] md:items-center">
      <div className="min-w-0">
        <span className="block truncate text-[13px] font-medium" title={s.title ?? undefined}>
          {s.title ?? 'Сессия без названия'}
        </span>
        <small className="block text-[11px] text-(--t-text-secondary)">
          {dateTime(s.endedAt ?? s.startedAt)} · {CHANNEL_LABEL[s.channel]}
          {hours !== null && ` · ${decimal(hours)} ч`}
        </small>
      </div>
      <Cardiogram session={s} />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] tabular-nums md:justify-end">
        <b className="text-[14px]">{money(s.costUsd)}</b>
        <span className="text-(--t-text-secondary)">{n0(s.mrs)} MR</span>
        <span className="text-(--t-text-secondary)">{n0(s.modelCalls)} вызовов</span>
        {s.over250kShare !== null && s.over250kShare >= 0.2 && (
          <Chip tone="bad">{pct(s.over250kShare)} выше 250K</Chip>
        )}
      </div>
    </li>
  );
};

const Body = ({ me }: { me: IEffMe }) => {
  const [sort, setSort] = useState<TSessionSort>('cost');
  const sessions = useMemo(() => sortSessions(me.sessions, sort), [me.sessions, sort]);
  const a = me.attention;
  const limit = me.limit;
  return (
    <>
      <Card
        title="Моё внимание"
        sub={`С ${shortDay(me.from)} по ${shortDay(me.to)}. Только ваши цифры: никто другой их не видит, рейтинга людей нет.`}
      >
        <KpiRow>
          <Kpi
            label="Ответ человека, медиана"
            value={minutes(a.replyP50Min)}
            sub={`p90 — ${minutes(a.replyP90Min)}`}
            hint="Сколько проходит от конца ответа агента до вашего сообщения."
          />
          <Kpi
            label="Автономная работа, p90"
            value={minutes(a.autonomyP90Min)}
            sub="без вас"
            hint="Как долго агент работал, не требуя вас, в 9 случаях из 10."
          />
          <Kpi
            label="Ожидание вашего ответа, p90"
            value={minutes(a.askWaitP90Min)}
            sub={`${n0(a.questions)} вопросов агента`}
            hint="Сколько агент простаивал в ожидании ответа на свой вопрос."
          />
          <Kpi
            label="Параллельных сессий, p90"
            value={decimal(a.parallelP90, 0)}
            sub={`${n0(a.interrupts)} прерываний`}
            hint="Сколько сессий одновременно были у вас в работе."
          />
        </KpiRow>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-[13px] text-(--t-text-secondary)">
          <span>
            Недельный лимит подписки:{' '}
            <b className="tabular-nums text-(--t-text)">
              {limit.weekUsedPct === null ? 'нет данных' : `${n0(limit.weekUsedPct)}%`}
            </b>
          </span>
          <span>
            из них прогоны харнеса:{' '}
            <b className="tabular-nums text-(--t-text)">{decimal(limit.evalWeekPct)}%</b>
          </span>
          {limit.resetsAt && <span>сброс {dateTime(limit.resetsAt)}</span>}
        </div>
      </Card>
      <Card
        title="Мои сессии"
        sub="Кардиограмма — сколько контекста перечитывает каждый вызов по ходу сессии. Красное — выше линии 250K: эту часть сэкономила бы передача работы свежей сессии. Список видит только владелец."
        actions={<Segmented label="Сортировка" value={sort} options={SORTS} onChange={setSort} />}
      >
        {sessions.length === 0 ? (
          <Empty text="За период у вас нет сессий" />
        ) : (
          <ul>
            {sessions.map((s) => (
              <SessionRow key={s.fileId} s={s} />
            ))}
          </ul>
        )}
      </Card>
    </>
  );
};

const SessionsTab = () => {
  const resource = useEfficiency<IEffMe>('/me?days=30');
  return (
    <Gate
      resource={resource}
      skeleton={
        <>
          <Skeleton className="mb-4 h-48" />
          <Skeleton className="h-[480px]" />
        </>
      }
    >
      {(me) => <Body me={me} />}
    </Gate>
  );
};

export default SessionsTab;
