// The chat's limits right in the field (HRN-1496), by the context ring: two thin bars, the five hours over the week,
// filled by what is left; on hover the words, «Лимиты Claude: 5 ч 89% · неделя 45%». A bar without a fresh reading is
// an empty track. The popover of the model pill has the whole card.
import { memo, useLayoutEffect, useRef } from 'react';
import { briefName, slotsOf } from '@/next/features/limits/limits-brief';
import { useNow } from '@/next/features/limits/limits-chip';
import { WINDOW, profileName, type LimitsView } from '@/next/features/limits/model';
import { t } from '@/next/i18n';
import '@/next/styles/limits.css';

const LimitsMini = memo(({ view }: { view: LimitsView }) => {
  const now = useNow();
  const ref = useRef<HTMLSpanElement>(null);
  const slots =
    view.state === 'ready'
      ? slotsOf(view.limits, now / 1000, !view.profile).filter((s) => s.kind !== WINDOW.month)
      : [];
  const fills = slots.map((s) => s.left ?? 0).join(',');

  useLayoutEffect(() => {
    const bars = ref.current?.querySelectorAll<HTMLElement>('i');
    fills.split(',').forEach((f, i) => bars?.[i]?.style.setProperty('--fill', `${f}%`));
  }, [fills]);

  if (slots.length === 0) return null;
  const provider = view.profile ? profileName(view.profile) : t(`next.agent.${view.provider}`);
  const words = slots.map((s) => `${briefName(s.kind)} ${s.left === null ? '—' : `${s.left}%`}`).join(' · ');
  const tip = t('next.limits.mini.tip', { provider, windows: words });
  return (
    <span ref={ref} className="hx-limmini hx-tipped" role="img" aria-label={tip}>
      <span className="hx-tip">{tip}</span>
      {slots.map((s) => (
        <i key={s.kind} data-level={s.level ?? undefined} />
      ))}
    </span>
  );
});

export default LimitsMini;
