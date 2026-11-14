// SPDX-License-Identifier: AGPL-3.0-only
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

// Pixel parity of @viz against the design board's own bundle. Each scene loads the reference page and the port page
// with the same query (theme, mode, metric), brings both to the same state (rest, a day hovered, a marker hovered),
// waits for the reveal animation to settle and screenshots the same area. The two PNGs are compared in a blank page:
// a pixel counts when any channel differs by more than TOLERANCE, and the share is taken of the chart's own area
// (the mount in the reference page), so the empty page around it does not thin the number out.
// The comparison sheets (reference | port | diff) go to PARITY_OUT.

const out = process.env.PARITY_OUT ?? join(process.cwd(), 'test-results', 'viz-parity');
const MAX_SHARE = Number(process.env.PARITY_MAX ?? 0.5);
const TOLERANCE = Number(process.env.PARITY_TOLERANCE ?? 8);
const CLIP = { x: 0, y: 0, width: 1440, height: 760 };

type Hover = 'rest' | 'day' | 'marker';
interface Scene {
  name: string;
  theme: 'light' | 'dark';
  mode: 'teams' | 'compare';
  k: number;
  hover: Hover;
}

const scenes: Scene[] = [];
for (const theme of ['light', 'dark'] as const) {
  for (const mode of ['teams', 'compare'] as const) {
    for (const hover of ['rest', 'day', 'marker'] as const) {
      scenes.push({ name: `${mode}-${hover}-${theme}`, theme, mode, k: 0, hover });
    }
  }
  scenes.push({ name: `teams-pct-day-${theme}`, theme, mode: 'teams', k: 1, hover: 'day' });
}

/** Screenshots until two shots in a row are identical (the reveal, the scrub and the bubble animations are over). */
async function settled(page: Page): Promise<Buffer> {
  let prev = await page.screenshot({ clip: CLIP });
  for (let i = 0; i < 30; i += 1) {
    await page.waitForTimeout(350);
    const next = await page.screenshot({ clip: CLIP });
    if (next.equals(prev)) return next;
    prev = next;
  }
  return prev;
}

async function shoot(page: Page, file: string, s: Scene) {
  await page.goto(`/${file}?theme=${s.theme}&mode=${s.mode}&k=${s.k}`);
  await page.waitForFunction('window.__vizMounted === true');
  await page.waitForSelector('canvas.viz-wave__canvas');
  await page.mouse.move(1300, 700);
  await settled(page);
  const mount = (await page.locator('#host').boundingBox())!;
  const canvas = (await page.locator('canvas.viz-wave__canvas').boundingBox())!;
  if (s.hover === 'day') {
    await page.mouse.move(canvas.x + canvas.width * 0.42, canvas.y + canvas.height * 0.45, { steps: 6 });
  } else if (s.hover === 'marker') {
    const marker = page.locator('.viz-wave__marker[data-visible="true"]').nth(1);
    await marker.waitFor({ state: 'attached' });
    const box = (await marker.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 6 });
  }
  const png = await settled(page);
  return { png, mount, canvas };
}

const results: Record<string, unknown> = {};
test.afterAll(() => {
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'parity.json'), JSON.stringify(results, null, 2));
});

for (const s of scenes) {
  test(s.name, async ({ page, browser }) => {
    const ref = await shoot(page, 'ref.html', s);
    const port = await shoot(page, 'port.html', s);
    const cmp = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await cmp.setContent('<!doctype html><title>diff</title>');
    await cmp.addScriptTag({ content: readFileSync(new URL('./diff-page.js', import.meta.url), 'utf8') });
    const r = (await cmp.evaluate(
      ([a, b, tol]) =>
        (
          globalThis as unknown as { __diff: (...args: unknown[]) => Promise<Record<string, unknown>> }
        ).__diff(a, b, tol),
      [
        `data:image/png;base64,${ref.png.toString('base64')}`,
        `data:image/png;base64,${port.png.toString('base64')}`,
        TOLERANCE,
      ] as const,
    )) as { over: number; exact: number; content: number; maxDelta: number; sheet: string };
    await cmp.close();
    const area = ref.mount.width * ref.mount.height;
    const share = (r.over / area) * 100;
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, `${s.name}.png`), Buffer.from(r.sheet.split(',')[1]!, 'base64'));
    results[s.name] = {
      areaPx: Math.round(area),
      differingPx: r.over,
      sharePct: Number(share.toFixed(3)),
      exactDifferingPx: r.exact,
      contentPx: r.content,
      maxChannelDelta: r.maxDelta,
      mount: ref.mount,
      portMount: port.mount,
    };
    console.log(
      `${s.name}: ${r.over} px differ (${share.toFixed(3)}% of ${Math.round(area)}), max delta ${r.maxDelta}, mount ${ref.mount.width}x${ref.mount.height} vs ${port.mount.width}x${port.mount.height}`,
    );
    expect(share).toBeLessThanOrEqual(MAX_SHARE);
  });
}
