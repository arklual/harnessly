// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import LimitsBrief, { resetShown, runsOutLine } from '@/next/features/limits/limits-brief';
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
    expect(runsOutLine([{ kind: 'seven_day', window: runsOut }])).toMatch(/^lasts until /);
    const lasts = win(50, 5 * 86400, forecast({}));
    expect(runsOutLine([{ kind: 'seven_day', window: lasts }])).toBeNull();
  });

  it("tells the five hours' reset while they run low, else the week's", () => {
    const week = { kind: 'seven_day', window: win(50, 5 * 86400) } as const;
    expect(resetShown([{ kind: 'five_hour', window: win(20, 3600) }, week])).toBe(week);
    const low = { kind: 'five_hour', window: win(90, 3600) } as const;
    expect(resetShown([low, week])).toBe(low);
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
    const rows = container.querySelectorAll('.hx-limb');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.querySelector('[data-level="low"]')?.textContent).toBe('20%');
    expect(container.textContent).toContain('lasts until');
    expect(container.textContent).not.toMatch(/confidence/i);
  });
});
