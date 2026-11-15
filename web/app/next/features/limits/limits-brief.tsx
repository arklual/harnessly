// The limits in the model pill's popover, quiet (HRN-1496): a subscription's name, then a line a window — «5 ч ▬▬── 89%
// 21:00», «неделя ▬▬▬─ 45% сб 14:00» — and one grey line only when the machine's forecast says the limit runs out
// before its reset («Хватит до ср 09:00»). An agent's five hours and week always stand, a dash when the machine has no
// fresh reading of the window: unknown is not hidden and not zero. Colour is only on a number that runs low.
import { useLayoutEffect, useRef } from 'react';
import LoadFailed, { LOAD_FAILED_SIZE } from '@/next/ui/load-failed';
import {
  FORECAST,
  WINDOW,
  clockOf,
  leftOf,
  levelOf,
  money,
  profileName,
  resetClock,
  type Level,
  type LimitsView,
  type LimitWindow,
  type ProviderLimits,
  type WindowKind,
} from '@/next/features/limits/model';
import { useNow } from '@/next/features/limits/limits-chip';
import { t } from '@/next/i18n';
import '@/next/styles/limits.css';

const BRIEF_KEY = {
  [WINDOW.fiveHour]: 'next.limits.brief.five',
  [WINDOW.sevenDay]: 'next.limits.brief.week',
  [WINDOW.month]: 'next.limits.brief.month',
} as const;

export const briefName = (kind: WindowKind): string => t(BRIEF_KEY[kind]);

/** A forecast is told to this precision: a guess to the minute is a lie. */
const ROUND_SEC: Record<WindowKind, number> = { five_hour: 5 * 60, seven_day: 3600, month: 3600 };

type Shown = { kind: WindowKind; window: LimitWindow };

/** One window as the card and the field's meter tell it: what is left and its level, or null when there is no fresh
 *  reading (the machine never had one, or the one it had is of a window that has reset since). */
export interface ISlot {
  kind: WindowKind;
  window: LimitWindow | null;
  left: number | null;
  level: Level | null;
}

/** The windows to show: an agent's five hours and week always (a slot without a reading says so), a month when there
 *  is one; another vendor's only the windows it reports. */
export const slotsOf = (limits: ProviderLimits | null, nowSec: number, agent: boolean): ISlot[] => {
  if (!limits) return [];
  const all = [
    { kind: WINDOW.fiveHour, window: limits.fiveHour },
    { kind: WINDOW.sevenDay, window: limits.sevenDay },
    { kind: WINDOW.month, window: limits.month },
  ];
  return all.flatMap(({ kind, window }) => {
    const fresh = window && window.resetsAt > nowSec ? window : null;
    const always = agent && kind !== WINDOW.month;
    if (!fresh && !always) return [];
    const left = fresh ? leftOf(fresh) : null;
    return [{ kind, window: fresh, left, level: left === null ? null : levelOf(left) }];
  });
};

/** When the limit runs out before its reset, as the line tells it; null when it lasts or the machine does not say. */
export const runsOutLine = (windows: readonly Shown[]): string | null => {
  const short = windows
    .flatMap(({ kind, window }) => {
      const f = window.forecast;
      if (f?.status !== FORECAST.exhausts || f.exhaustAt === null) return [];
      if (f.exhaustAt >= window.resetsAt) return [];
      const at = Math.round(f.exhaustAt / ROUND_SEC[kind]) * ROUND_SEC[kind];
      return [{ at, weekly: kind !== WINDOW.fiveHour }];
    })
    .sort((a, b) => a.at - b.at)[0];
  return short ? t('next.limits.brief.lastsTo', { at: clockOf(short.at, short.weekly) }) : null;
};

const Win = ({ slot, provider }: { slot: ISlot; provider: string }) => {
  const barRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    barRef.current?.style.setProperty('--fill', `${slot.left ?? 0}%`);
  }, [slot.left]);
  const name = briefName(slot.kind);
  return (
    <div
      className="hx-limb__win"
      data-level={slot.level ?? undefined}
      data-none={slot.window ? undefined : true}
    >
      <span className="hx-limb__wname">{name}</span>
      <span
        ref={barRef}
        className="hx-limb__bar"
        role="meter"
        aria-label={t('next.limits.brief.aria', { provider, window: name, left: slot.left ?? 0 })}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={slot.left ?? undefined}
      />
      <span className="hx-limb__pct">{slot.left === null ? '—' : `${slot.left}%`}</span>
      <span className="hx-limb__reset">
        {slot.window ? resetClock(slot.kind, slot.window.resetsAt) : t('next.limits.brief.noData')}
      </span>
    </div>
  );
};

const Row = ({
  name,
  limits,
  now,
  agent,
}: {
  name: string;
  limits: ProviderLimits | null;
  now: number;
  agent: boolean;
}) => {
  const slots = slotsOf(limits, now / 1000, agent);
  const fresh = slots.flatMap((s) => (s.window ? [{ kind: s.kind, window: s.window }] : []));
  const forecast = runsOutLine(fresh);
  if (slots.length === 0 && !limits?.balance) return null;
  return (
    <div className="hx-limb">
      <div className="hx-limb__head">
        <b className="hx-limb__name">{name}</b>
        {slots.length === 0 && limits?.balance && (
          <span className="hx-limb__pct">{money(limits.balance)}</span>
        )}
      </div>
      {slots.map((slot) => (
        <Win key={slot.kind} slot={slot} provider={name} />
      ))}
      {forecast && <p className="hx-limb__fc">{forecast}</p>}
    </div>
  );
};

/** The chat's limits and the machine's other subscriptions. */
const LimitsBrief = ({ view }: { view: LimitsView }) => {
  const now = useNow();
  const name = view.profile ? profileName(view.profile) : t(`next.agent.${view.provider}`);
  if (view.state === 'failed') {
    return view.onRetry ? (
      <LoadFailed
        size={LOAD_FAILED_SIZE.inline}
        title={t('next.load.limits')}
        reason={t('next.limits.failed')}
        onRetry={view.onRetry}
      />
    ) : (
      <p className="hx-limb__fc">{t('next.limits.failed')}</p>
    );
  }
  const own =
    view.limits !== null &&
    (slotsOf(view.limits, now / 1000, !view.profile).length > 0 || view.limits.balance);
  return (
    <div className="hx-limbs">
      {own ? (
        <Row name={name} limits={view.limits} now={now} agent={!view.profile} />
      ) : (
        <p className="hx-limb__fc">{view.limits?.error ?? t('next.limits.none', { provider: name })}</p>
      )}
      {(view.others ?? []).map((o) => (
        <Row
          key={o.key}
          name={o.name ?? t(`next.agent.${o.provider ?? view.provider}`)}
          limits={o.limits}
          now={now}
          agent={o.provider !== null}
        />
      ))}
    </div>
  );
};

export default LimitsBrief;
