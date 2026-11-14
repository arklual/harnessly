// SPDX-License-Identifier: AGPL-3.0-only
// The chart of the parity scenes, built from a viz namespace and a createElement: the same code runs against the
// reference bundle and against the port, so both get identical props, tooltip and effect card.
import type { createElement, ReactElement } from 'react';

import fixture from './fixture.json';

export type Mode = 'teams' | 'compare';

/** What the scene needs from a viz build (the reference bundle's window namespace and the port's exports both fit). */
export interface VizApi {
  VizWave: unknown;
  createSource: (o: unknown) => unknown;
  formatBucketTitle: (t: number, g: string, step: number) => string;
  renderMarkerIcon: (m: unknown) => unknown;
}

interface Metric {
  name: string;
  fmt: 'usd' | 'pct';
  low: boolean;
  unit: unknown;
  t: number[][];
  now: number[];
  prev: number[];
}

interface Marker {
  d: number;
  kind: string;
  label: string;
  detail: string;
}

const metrics = fixture.metrics as unknown as Metric[];
const MK = fixture.markers as unknown as Marker[];
const TM: [string, string][] = [
  ['Фронт', '#8968f4'],
  ['Бэкенд', '#25a897'],
  ['Дизайн', '#c8830b'],
  ['Без команды', '#7c7c86'],
];
const HOUR = 36e5;
const DAY = 864e5;
const day0 = Date.UTC(2026, 9, 1) - 3 * HOUR;
const dayAt = (i: number) => day0 + i * DAY;
const extent = { start: day0, end: dayAt(30), now: dayAt(30) };
const ru = (v: number, d: number) =>
  v.toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d });
const FMT: Record<Metric['fmt'], (v: number) => string> = {
  usd: (v) => `$${ru(v, 1)}`,
  pct: (v) => `${ru(v, v < 10 ? 1 : 0)}%`,
};

/** Hourly arrays with one value at noon of each day, as the board feeds its source. */
const hourly = (daily: number[]) => {
  const len = Math.ceil((extent.now - extent.start) / HOUR);
  const a = new Float64Array(len).fill(NaN);
  daily.forEach((v, d) => {
    for (let q = 0; q < 24; q += 1) a[d * 24 + q] = 0;
    a[d * 24 + 12] = v;
  });
  return a;
};

export function makeSource(V: VizApi): unknown {
  const hv: Record<string, unknown> = {};
  const length = Math.ceil((extent.now - extent.start) / HOUR);
  metrics.forEach((m, i) => {
    const t: Record<string, Float64Array> = {};
    m.t.forEach((s, j) => {
      t[`t${j}`] = hourly(s);
    });
    hv[`T${i}`] = { start: extent.start, length, values: t };
    hv[`C${i}`] = { start: extent.start, length, values: { now: hourly(m.now), prev: hourly(m.prev) } };
  });
  return V.createSource({ hourly: hv, extent, latency: 0 });
}

interface TipValue {
  id: string;
  label: string;
  value: number;
  color: string;
}

interface TipContext {
  start: number;
  granularity: string;
  step: number;
  seriesId?: string;
  values: TipValue[];
  markers: { id: string; label: string }[];
}

interface EffectContext {
  marker: { t: number; d: number; label: string; detail: string; kind: string };
  series: { id: string; color: string }[];
}

export function chart(
  V: VizApi,
  h: typeof createElement,
  source: unknown,
  k: number,
  mode: Mode,
): ReactElement {
  const m = metrics[k]!;
  const f = FMT[m.fmt];
  const teams = mode === 'teams';
  const slots = [0, 2, 1, 'other'];
  const series = teams
    ? TM.map(([n], j) => ({ id: `t${j}`, label: n, slot: slots[j] }))
    : [
        { id: 'now', label: 'Этот период', slot: 0 },
        { id: 'prev', label: 'Период сравнения', slot: 'other' },
      ];
  const vals = (id: string) => (id === 'now' ? m.now : id === 'prev' ? m.prev : m.t[Number(id.slice(1))]!);
  const ids = series.map((s) => s.id);
  const markers = MK.map((x) => ({
    id: `m${x.d}`,
    t: dayAt(x.d) + 12 * HOUR,
    kind: x.kind,
    priority: 1,
    series: teams ? ids : ['now'],
    label: x.label,
    detail: x.detail,
    d: x.d,
  }));
  const swatch = (color: string) =>
    h(
      'svg',
      { className: 'viz-swatch', viewBox: '0 0 10 10', 'aria-hidden': 'true' },
      h('circle', { cx: 5, cy: 5, r: 4, fill: color, stroke: color, strokeWidth: 1.5 }),
    );
  const tooltip = (ctx: TipContext) => {
    const rows = ctx.values.slice();
    if (teams) rows.sort((a, b) => (b.value || 0) - (a.value || 0));
    const ok = (v: number) => Number.isFinite(v);
    const avg = rows.reduce((s, r) => s + (r.value || 0), 0) / Math.max(1, rows.length);
    const diff =
      ctx.values.length === 2
        ? ctx.values.find((r) => r.id === 'now')!.value - ctx.values.find((r) => r.id === 'prev')!.value
        : NaN;
    return h(
      'div',
      { className: 'viz-tip' },
      h(
        'div',
        { className: 'viz-tip__title' },
        h('span', null, V.formatBucketTitle(ctx.start, ctx.granularity, ctx.step)),
      ),
      rows.map((r) =>
        h(
          'div',
          { className: 'viz-tip__row', key: r.id, 'data-focus': r.id === ctx.seriesId || undefined },
          swatch(r.color),
          h('span', { className: 'viz-tip__label' }, r.label),
          h('b', { className: 'viz-tip__value' }, ok(r.value) ? f(r.value) : '—'),
        ),
      ),
      teams
        ? h(
            'div',
            { className: 'viz-tip__total' },
            h('span', null, 'В среднем по командам'),
            h('b', null, f(avg)),
          )
        : ok(diff)
          ? h(
              'div',
              { className: 'viz-tip__total' },
              h('span', null, 'Разница'),
              h('b', null, `${diff > 0 ? '+' : diff < 0 ? '−' : ''}${f(Math.abs(diff))}`),
            )
          : null,
      ctx.markers.map((x) =>
        h(
          'div',
          { className: 'viz-tip__event', key: x.id },
          V.renderMarkerIcon(x) as ReactElement,
          h('span', null, `Изменение: ${x.label}`),
        ),
      ),
    );
  };
  const effect = (ctx: EffectContext) => {
    const x = ctx.marker;
    const wb = Math.max(1, Math.min(7, x.d));
    const wa = Math.max(1, Math.min(7, 30 - x.d));
    const avg = (a: number[], from: number, to: number) => {
      const s = a.slice(from, to);
      return s.reduce((p, v) => p + v, 0) / s.length;
    };
    const rows = series
      .filter((s) => (teams ? true : s.id === 'now'))
      .map((s) => {
        const a = vals(s.id);
        const before = avg(a, x.d - wb, x.d);
        const after = avg(a, x.d, x.d + wa);
        const pct = ((after - before) / before) * 100;
        const flat = Math.abs(pct) < 3;
        const better = m.low ? pct < 0 : pct > 0;
        const color = ctx.series.find((c) => c.id === s.id);
        return {
          id: s.id,
          label: s.label,
          color: color && color.color,
          change: `${f(before)} → ${f(after)}`,
          pct,
          tone: flat ? 'flat' : better ? 'good' : 'bad',
        };
      });
    const days = (n: number) => `${n} ${n === 1 ? 'день' : n < 5 ? 'дня' : 'дней'}`;
    const word: Record<string, string> = { good: 'лучше', bad: 'хуже', flat: 'в пределах шума' };
    return h(
      'div',
      { className: 'viz-tip viz-tip--effect' },
      h(
        'div',
        { className: 'viz-tip__kicker' },
        V.renderMarkerIcon(x) as ReactElement,
        h(
          'span',
          null,
          new Date(x.t).toLocaleDateString('ru-RU', {
            day: 'numeric',
            month: 'long',
            timeZone: 'Europe/Moscow',
          }),
        ),
      ),
      h('div', { className: 'viz-tip__title' }, x.label),
      h('div', { className: 'viz-tip__subtitle' }, x.detail),
      h('div', { className: 'anx-eff__h' }, `${m.name} — до и после`),
      rows.map((r) =>
        h(
          'div',
          { className: 'viz-tip__effect', key: r.id },
          swatch(r.color || 'currentColor'),
          h('span', { className: 'viz-tip__label' }, r.label),
          h('span', { className: 'viz-tip__change' }, r.change),
          h(
            'span',
            { className: 'anx-delta', 'data-tone': r.tone },
            r.tone === 'flat'
              ? word.flat
              : `${r.pct > 0 ? '↑' : '↓'} ${ru(Math.abs(r.pct), 0)}% · ${word[r.tone]}`,
          ),
        ),
      ),
      h(
        'div',
        { className: 'viz-tip__note' },
        `Среднее за ${days(wb)} до и ${days(wa)} после${Math.min(wb, wa) < 7 ? ' — меньше недели данных' : ''}`,
      ),
    );
  };
  return h(V.VizWave as never, {
    source,
    metric: `${teams ? 'T' : 'C'}${k}`,
    granularity: 'day',
    series,
    options: { mode: 'overlay', unit: m.unit, zones: false, points: 'none', peak: false, gradient: 0.3 },
    markers,
    renderMarkerIcon: V.renderMarkerIcon,
    markerLabel: (x: { label: string }) => x.label,
    renderTooltip: tooltip,
    renderEffect: effect,
    navigator: true,
    zoomControls: true,
    size: 'l',
  });
}
