// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import LimitsBrief, { runsOutLine, slotsOf } from '@/next/features/limits/limits-brief';
import type { LimitForecast, LimitsView, LimitWindow } from '@/next/features/limits/model';

const now = Math.floor(Date.now() / 1000);
const forecast = (over: Partial<LimitForecast>): LimitForecast => ({
  status: 'lasts_until_reset',
  exhaustAt: null,
  exhaustRange: null,
  usedAtReset: null,
  confidence: 'medium',
  reason: null,
  lastAt: null,
  resetsAt: null,
  profile: true,
  ...over,
});
const win = (usedPct: number, resetsIn: number, f: LimitForecast | null = null): LimitWindow => ({
  usedPct,
  resetsAt: now + resetsIn,
  forecast: f,
});

describe('the quiet limits card (HRN-1496)', () => {
  it('says when the limit runs out only when it is before the reset', () => {
    const runsOut = win(50, 5 * 86400, forecast({ status: 'exhausts_before_reset', exhaustAt: now + 86400 }));
    expect(runsOutLine([{ kind: 'seven_day', window: runsOut }])).toMatch(/^Lasts until /);
    const lasts = win(50, 5 * 86400, forecast({}));
    expect(runsOutLine([{ kind: 'seven_day', window: lasts }])).toBeNull();
  });

  it("keeps an agent's five hours as a dash when the reading is of a window that has reset", () => {
    const limits = {
      fiveHour: win(11, -60 * 3600),
      sevenDay: win(45, 5 * 86400),
      month: null,
      balance: null,
      estimate: false,
      unofficial: false,
      updatedAt: null,
      plan: null,
      error: null,
      rejected: false,
    };
    const slots = slotsOf(limits, now, true);
    expect(slots.map((s) => [s.kind, s.left])).toEqual([
      ['five_hour', null],
      ['seven_day', 55],
    ]);
    expect(slotsOf(limits, now, false).map((s) => s.kind)).toEqual(['seven_day']);
  });

  it('draws a line a subscription, colour only on a low number, no confidence words', () => {
    const view: LimitsView = {
      state: 'ready',
      provider: 'claude',
      limits: {
        fiveHour: win(80, 3600),
        sevenDay: win(50, 5 * 86400, forecast({ status: 'exhausts_before_reset', exhaustAt: now + 86400 })),
        month: null,
        balance: null,
        estimate: false,
        unofficial: false,
        updatedAt: null,
        plan: null,
        error: null,
        rejected: false,
      },
      spend: null,
    };
    const { container } = render(<LimitsBrief view={view} />);
    expect(container.querySelectorAll('.hx-limb')).toHaveLength(1);
    expect(container.querySelector('.hx-limb__win[data-level="low"] .hx-limb__pct')?.textContent).toBe('20%');
    expect(container.textContent).toContain('Lasts until');
    expect(container.textContent).not.toMatch(/confidence/i);
  });
});
