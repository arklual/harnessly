// The limits in the model pill's popover, quiet (HRN-1496): a line per subscription, «Claude  5 ч 82% · неделя 50%»,
// a thin bar of the window with the least left under it, and a grey line «Сброс сб 14:00», with «хватит до ср 09:00»
// only when the machine's forecast says the limit runs out before its reset. Colour is only on a number that runs low.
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
  windowsOf,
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

/** A forecast is told to this precision: a guess to the minute is a lie. */
const ROUND_SEC: Record<WindowKind, number> = { five_hour: 5 * 60, seven_day: 3600, month: 3600 };

type Shown = { kind: WindowKind; window: LimitWindow };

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

/** The reset the line tells: the five hours' while they run low, else the longest window's. */
export const resetShown = (windows: readonly Shown[]): Shown | null => {
  const five = windows.find((w) => w.kind === WINDOW.fiveHour);
  if (five && levelOf(leftOf(five.window)) !== 'ok') return five;
  return windows[windows.length - 1] ?? null;
};

const Row = ({ name, limits, now }: { name: string; limits: ProviderLimits | null; now: number }) => {
  const barRef = useRef<HTMLSpanElement>(null);
  const windows = windowsOf(limits, now / 1000);
  const least = windows.length > 0 ? Math.min(...windows.map((w) => leftOf(w.window))) : null;
  const reset = resetShown(windows);
  const meta = [
    reset ? t('next.limits.brief.reset', { at: resetClock(reset.kind, reset.window.resetsAt) }) : null,
    runsOutLine(windows),
  ]
    .filter(Boolean)
    .join(' · ');

  useLayoutEffect(() => {
    if (least !== null) barRef.current?.style.setProperty('--fill', `${least}%`);
  }, [least]);

  if (windows.length === 0 && !limits?.balance) return null;
  return (
    <div className="hx-limb">
      <div className="hx-limb__row">
        <b className="hx-limb__name">{name}</b>
        <span className="hx-limb__vals">
          {windows.length === 0 && limits?.balance && <span>{money(limits.balance)}</span>}
          {windows.map((w, i) => {
            const left = leftOf(w.window);
            return (
              <span key={w.kind}>
                {i > 0 && ' · '}
                {t(BRIEF_KEY[w.kind])} <span data-level={levelOf(left)}>{left}%</span>
              </span>
            );
          })}
        </span>
      </div>
      {least !== null && (
        <span
          ref={barRef}
          className="hx-limb__bar"
          role="meter"
          aria-label={t('next.limits.brief.aria', { provider: name, left: least })}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={least}
        />
      )}
      {meta && <p className="hx-limb__fc">{meta}</p>}
    </div>
  );
};

/** The chat's limits and the machine's other subscriptions, a line each. */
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
  const own = windowsOf(view.limits, now / 1000).length > 0 || view.limits?.balance;
  return (
    <div className="hx-limbs">
      {own ? (
        <Row name={name} limits={view.limits} now={now} />
      ) : (
        <p className="hx-limb__fc">{view.limits?.error ?? t('next.limits.none', { provider: name })}</p>
      )}
      {(view.others ?? []).map((o) => (
        <Row
          key={o.key}
          name={o.name ?? t(`next.agent.${o.provider ?? view.provider}`)}
          limits={o.limits}
          now={now}
        />
      ))}
    </div>
  );
};

export default LimitsBrief;
