// The page of the day the host draws itself from a stage view's feed (HRN-1457), on a real runtime with
// HARNESSLY_UI_SLOTS=on. The feed is the example one (examples/ext-day-feed), answered at https://example.com/day by the
// browser's router; the clock stands on the day the example's dates are written for. Screenshots go to SLOT_SHOTS when
// it is set.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test } from '@playwright/test';

import { startRuntime } from './runtime';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const PASSWORD = 'correct horse';
const SHOTS = process.env.SLOT_SHOTS;
const FEED = 'https://example.com/day';
const NOW = new Date('2026-03-12T10:40:00Z');
const feedFile = (name: string) => readFileSync(join(repo, 'examples', 'ext-day-feed', 'feed', name), 'utf8');

test('the page of the day is drawn by the host from the feed a stage view names', async ({ browser }) => {
  const root = mkdtempSync(join(tmpdir(), 'hs-day-feed-'));
  const rt = await startRuntime({ root, env: { HARNESSLY_UI_SLOTS: 'on' } });
  try {
    let cli = process.env.HARNESSLY_BIN;
    if (!cli) {
      cli = join(root, 'harnessly');
      execFileSync('go', ['build', '-o', cli, './cmd/harnessly'], { cwd: repo, stdio: 'inherit' });
    }
    execFileSync(cli, ['app', 'install', join(repo, 'examples', 'ext-home-stage')], {
      env: { ...process.env, HARNESSLY_DATA_DIR: join(rt.home, '.harnessly') },
      stdio: 'inherit',
    });
    const context = await browser.newContext({ locale: 'en-US', timezoneId: 'UTC' });
    const page = await context.newPage();
    await page.clock.setFixedTime(NOW);

    // The stage view of the example names the feed: the list of the installed apps gets the field on its way to the
    // page.
    await page.route(/\/installed-apps(\?|$)/, async (route) => {
      const res = await route.fetch();
      const list = (await res.json()) as { apps: { views?: { height?: string; feed?: string }[] }[] };
      for (const app of list.apps)
        for (const view of app.views ?? []) if (view.height === 'stage') view.feed = FEED;
      await route.fulfill({ response: res, json: list });
    });
    // The feed's site: the day, a thing, and what the person decided about it.
    const written: { path: string; marked: string | undefined; body: string }[] = [];
    await page.route('https://example.com/**', async (route) => {
      const req = route.request();
      const origin = new URL(page.url()).origin;
      const headers = {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Headers': 'Content-Type, X-Requested-With',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      };
      const path = new URL(req.url()).pathname;
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (req.method() === 'POST') {
        written.push({ path, marked: req.headers()['x-requested-with'], body: req.postData() ?? '' });
        return route.fulfill({ status: 200, headers, json: {} });
      }
      const item = /^\/day\/items\/(\d+)$/.exec(path);
      if (item)
        return route.fulfill({
          status: 200,
          headers,
          contentType: 'application/json',
          body: feedFile(`items/${item[1]}.json`),
        });
      if (path === '/day')
        return route.fulfill({
          status: 200,
          headers,
          contentType: 'application/json',
          body: feedFile('day.json'),
        });
      return route.fulfill({ status: 404, headers, body: 'not found' });
    });

    await page.goto(`${rt.url}/`);
    const setup = page.getByTestId('setup-form');
    await setup.locator('input[name=password]').fill(PASSWORD);
    await setup.locator('input[name=confirm]').fill(PASSWORD);
    await setup.locator('button[type=submit]').click();
    await expect(page.locator('.hx-app')).toBeVisible();
    // «Что нового» and the welcome of the lessons come up once on a fresh browser; the person puts them away first.
    for (const close of ['.hx-news__ok', '.hx-learn-hello__x']) {
      const el = page.locator(close);
      await el.waitFor({ timeout: 10_000 }).then(
        () => el.click(),
        () => undefined,
      );
      await expect(el).toHaveCount(0);
    }
    // The machine's setup card of a fresh runtime stands over the greeting; the person hides it.
    const quiet = page.locator('.hx-setup__quiet');
    await quiet.waitFor({ timeout: 10_000 }).then(
      () => quiet.click(),
      () => undefined,
    );
    await expect(page.locator('.hx-setup')).toHaveCount(0);

    // The host draws the day itself: no frame on the stage, the greeting of the day over the field.
    await expect(page.locator('.hx-stage[data-home=stage]')).toBeVisible({ timeout: 30_000 });
    const day = page.locator('.hx-home-stage .hx-day');
    await expect(day.getByText('Review the export merge request')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.hx-home-stage iframe')).toHaveCount(0);
    await expect(page.locator('.hx-hello__title')).toHaveText('Good morning, Alex');
    await expect(page.locator('.hx-hello__sub')).toContainText('Start with the export review');
    await expect(day.locator('.hx-day-k__now')).toHaveAttribute('data-t', '10:40');
    await expect(day.locator('.hx-day-e[data-stack]')).toHaveCount(1);
    // The field stays over the page of the day.
    const fieldBox = await page.locator('.hx-dock').boundingBox();
    const stageBox = await page.locator('.hx-home-stage').boundingBox();
    expect(fieldBox && stageBox && fieldBox.y + fieldBox.height <= stageBox.y + 4).toBe(true);

    const shoot = async (name: string) => {
      if (!SHOTS) return;
      mkdirSync(SHOTS, { recursive: true });
      for (const theme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: theme });
        for (const [w, h] of [
          [1440, 900],
          [390, 844],
        ] as const) {
          await page.setViewportSize({ width: w, height: h });
          await page.waitForTimeout(500);
          await page.screenshot({ path: join(SHOTS, `day-${name}-${theme}-${w}.png`) });
        }
      }
      await page.emulateMedia({ colorScheme: 'light' });
      await page.setViewportSize({ width: 1440, height: 900 });
    };
    await shoot('page');

    // On a phone the whole greeting stays in sight over the field, with its second line.
    await page.setViewportSize({ width: 390, height: 844 });
    const stageTop = (await page.locator('.hx-stage[data-home=stage]').boundingBox())?.y ?? 0;
    await expect
      .poll(async () => (await page.locator('.hx-hello__title').boundingBox())?.y ?? -1)
      .toBeGreaterThanOrEqual(stageTop);
    const helloBox = await page.locator('.hx-hello').boundingBox();
    const dockBox = await page.locator('.hx-dock .hx-composer__input').boundingBox();
    expect(helloBox && dockBox && helloBox.y + helloBox.height <= dockBox.y).toBe(true);
    await page.setViewportSize({ width: 1440, height: 900 });

    // What the agent gathered for a meeting comes up over the strip.
    await day.locator('.hx-day-e', { hasText: 'Venue call' }).hover();
    await expect(page.locator('.hx-day-pop')).toContainText('Dana asks whether Friday still stands.');
    await page.mouse.move(5, 5);
    await expect(page.locator('.hx-day-pop')).toHaveCount(0);

    // The agent's offer stays on the strip when the person takes it; the feed has nothing to write it with yet.
    const offer = day.locator('.hx-day-e[data-offer]');
    await offer.hover();
    await page.locator('.hx-day-pop').getByRole('button', { name: 'Put it' }).click();
    await expect(day.locator('.hx-day-e[data-offer]')).toHaveCount(0);
    await expect(day.locator('.hx-day-e', { hasText: 'Numbers with Lee' })).toBeVisible();

    // A link of the greeting opens the thing into its chat; the field gives way to it.
    await page.locator('.hx-hello__sub .hx-day-link', { hasText: 'the export review' }).click();
    const item = page.locator('.hx-day-item');
    await expect(item.getByText('What the agent would change')).toBeVisible();
    await expect(page.locator('.hx-dock')).toBeHidden();
    await item.getByRole('button', { name: 'Show the other files' }).click();
    await expect(item.getByText('package.json')).toBeVisible();
    await shoot('item');
    await item.getByRole('button', { name: 'Send the comments to Robin' }).click();
    await expect.poll(() => written.length).toBe(1);
    expect(written[0]).toEqual({ path: '/day/items/101/take', marked: 'harnessly', body: '{}' });
    await item.getByRole('button', { name: 'Back' }).click();
    await expect(item).toHaveCount(0);
    await expect(page.locator('.hx-dock .hx-composer__input')).toBeVisible();
    await context.close();
  } finally {
    await rt.stop();
  }
});
