// Sharing a deck never waits for its PDF: while the agent is still writing the deck, «Share» makes a link that can be
// copied at once, a guest opens it, the PDF shows up for that guest later without a reload, and an edited slide gets
// the guest a rebuilt PDF. The Chrome the runtime prints with is held back until the guest has the page open (never
// longer than the runtime's wait for a browser), so the PDF is surely late. Last,
// the machine CLI (E2E_MACHINE_CLI: llm-platform's bin/cli.js, the machine CLI of the old runtime) saves a slide's notes.
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, type Frame, type Page, test } from '@playwright/test';

import { deckGateway, pageId, SLIDES, slideFile } from './deck-rig';
import { type Runtime, startRuntime } from './runtime';

const PASSWORD = 'correct horse';
/** How long Chrome is held back at most, s: well under the runtime's 15 s wait for a starting browser. */
const CHROME_HOLD = 6;
const NEW_TITLE = 'Acme yearly review';

test.describe.configure({ mode: 'serial', timeout: 240_000 });

let rt: Runtime;
let page: Page;
let project = '';
let guestUrl = '';
let guest: Page;
/** While this file is there, Chrome waits before it starts. */
let hold = '';
const gw = deckGateway(
  () => rt,
  () => project,
);

const shots = () => process.env.E2E_SHOTS ?? tmpdir();
const lib = () => join(rt.home, 'project', 'design-artifacts', project);
const pdfFile = () => join(lib(), '.media', 'published', 'deck.pdf');
const pdfPages = (bytes: Buffer) => bytes.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length ?? 0;
const published = (): Buffer | null => (existsSync(pdfFile()) ? readFileSync(pdfFile()) : null);
const pdfTime = () => (existsSync(pdfFile()) ? statSync(pdfFile()).mtimeMs : 0);
const sharePop = () => page.getByRole('dialog', { name: 'Share' });
const pdfLine = () => sharePop().locator('[data-pdf]');
const bar = (k: string) => page.locator(`.hx-deck__bar [data-k="${k}"]`);

/** A slide as the agent writes it: the board and its page. */
const writeSlide = (i: number) => {
  const file = `slide-${i + 1}.dc.html`;
  writeFileSync(join(lib(), 'project', file), slideFile(SLIDES[i]));
  writeFileSync(
    join(lib(), 'meta', 'pages', `${pageId(i)}.json`),
    JSON.stringify({ id: pageId(i), title: SLIDES[i].title, file, w: 1920, h: 1080, order: i + 1 }),
  );
};

const frameOf = async (p: Page): Promise<Frame> => {
  const handle = await p.locator('iframe.hx-deck__frame').last().elementHandle({ timeout: 30_000 });
  const frame = await handle?.contentFrame();
  if (!frame) throw new Error('no slide frame');
  return frame;
};

/** The guest link's PDF as a guest downloads it, through the gateway's stand-in. */
const guestPdf = async () => {
  const res = await fetch(`${guestUrl}/m/deck.pdf`);
  return { status: res.status, bytes: Buffer.from(await res.arrayBuffer()) };
};

test.beforeAll(async ({ browser }) => {
  guest = await browser.newPage();
  const root = mkdtempSync(join(tmpdir(), 'hs-deck-pdf-e2e-'));
  const secretFile = join(root, 'secret');
  writeFileSync(secretFile, gw.secret);
  const chrome = join(root, 'held-chrome');
  hold = join(root, 'hold');
  writeFileSync(hold, '');
  const real = process.env.RUNTIME_DESIGN_CHROME ?? '/usr/bin/google-chrome';
  writeFileSync(
    chrome,
    `#!/bin/sh\ni=0\nwhile [ -f '${hold}' ] && [ $i -lt ${CHROME_HOLD} ]; do sleep 1; i=$((i+1)); done\nexec '${real}' "$@"\n`,
  );
  chmodSync(chrome, 0o755);
  rt = await startRuntime({
    root,
    env: {
      RUNTIME_WEB_FEATURES: 'chats,design',
      AGENT_SECRET_FILE: secretFile,
      RUNTIME_DESIGN_CHROME: chrome,
      // The headers a machine's CLI sends its token in (the old CLI still sends x-pmux-token).
      RUNTIME_CLI_TOKEN_HEADERS: 'x-ticksly-token,x-pmux-token,x-cli-token',
    },
  });
  await gw.start();
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  page = await context.newPage();
  await gw.stubAccess(page);
});

test.afterAll(async () => {
  await guest?.close();
  await page?.context().close();
  await gw.stop();
  await rt?.stop();
});

test('1. the agent has written two slides of five', async () => {
  await page.goto(`${rt.url}/`);
  const setup = page.getByTestId('setup-form');
  await setup.locator('input[name=password]').fill(PASSWORD);
  await setup.locator('input[name=confirm]').fill(PASSWORD);
  await setup.locator('button[type=submit]').click();
  await expect(page.locator('.hx-app')).toBeVisible();
  const made = await page.evaluate(async () => {
    const res = await fetch('/api/v2/designly/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Quarterly review',
        brief: 'A five-slide quarterly review',
        kind: 'slides',
        provider: 'claude',
        model: null,
        effort: null,
        designSystem: null,
      }),
    });
    return { status: res.status, body: (await res.json()) as { id?: string } };
  });
  expect(made.status, JSON.stringify(made.body)).toBe(200);
  project = made.body.id ?? '';
  writeSlide(0);
  writeSlide(1);
  await page.goto(`${rt.url}/agents/designly/${project}`);
  await expect((await frameOf(page)).locator('h1')).toHaveText(SLIDES[0].head, { timeout: 30_000 });
  // The release notes the page shows once would cover the share sheet.
  const news = page.getByRole('button', { name: 'Got it' });
  if (await news.isVisible()) await news.click();
});

test('2. «Share» makes a link that can be copied at once, before any PDF', async () => {
  await bar('share').click();
  await expect(sharePop()).toBeVisible();
  const asked = Date.now();
  await sharePop().getByRole('radio', { name: 'Anyone with the link' }).click();
  await expect(sharePop().locator('.hx-deck-share__link')).toBeVisible({ timeout: 10_000 });
  const tookMs = Date.now() - asked;
  // The share sheet says, quietly, that the PDF is coming.
  await expect(pdfLine()).toHaveAttribute('data-pdf', 'building');
  await expect(pdfLine()).toHaveText('The PDF is being prepared — the link already works');
  await page.screenshot({ path: join(shots(), 'share-1-link-at-once-1440.png') });
  // The link is there while the PDF is not: nothing waited for it.
  expect(published(), 'the PDF was built before the link').toBeNull();
  expect(tookMs).toBeLessThan(10_000);
  expect(gw.links).toHaveLength(1);
  guestUrl = String(gw.links[0].url);
  expect(gw.links[0].view).toMatchObject({ pdf: true });

  // A guest opens the link right away, while the PDF is still being built.
  expect(published(), 'the PDF was there before the guest came').toBeNull();
  await guest.goto(guestUrl);
  const handle = await guest.locator('iframe').first().elementHandle({ timeout: 30_000 });
  const frame = await handle?.contentFrame();
  if (!frame) throw new Error('no slide on the guest page');
  await expect(frame.locator('h1')).toHaveText(SLIDES[0].head, { timeout: 30_000 });
  await expect(guest.getByRole('button', { name: 'More' })).toHaveCount(0);
  await guest.screenshot({ path: join(shots(), 'share-2-guest-before-pdf-1440.png') });
  rmSync(hold, { force: true });

  await sharePop().getByRole('button', { name: 'Copy' }).click();
  await expect(page.getByText('Link copied')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(guestUrl);
  // The agent goes on writing the deck.
  writeSlide(2);
  writeSlide(3);
  writeSlide(4);
});

test('3. the PDF shows up for the guest later, without a reload', async () => {
  const more = guest.getByRole('button', { name: 'More' });
  // The PDF is built in the background and published; the open page finds it.
  await expect.poll(() => published() !== null, { timeout: 150_000 }).toBe(true);
  await expect(more).toBeVisible({ timeout: 30_000 });
  await more.click();
  await expect(guest.getByRole('menuitem', { name: /^PDF/ })).toBeVisible();
  await guest.screenshot({ path: join(shots(), 'share-3-guest-pdf-1440.png') });
  const got = await guestPdf();
  expect(got.status).toBe(200);
  expect(got.bytes.subarray(0, 5).toString()).toBe('%PDF-');
  await guest.keyboard.press('Escape');
  await guest.setViewportSize({ width: 390, height: 844 });
  await guest.waitForTimeout(600);
  await guest.screenshot({ path: join(shots(), 'share-3-guest-pdf-390.png') });
});

test('4. the PDF catches up with the slides the agent wrote after the link was made', async () => {
  await expect.poll(() => pdfPages(published() ?? Buffer.alloc(0)), { timeout: 180_000 }).toBe(5);
  await expect(pdfLine()).toHaveAttribute('data-pdf', 'ready', { timeout: 30_000 });
  await expect(pdfLine()).toContainText('PDF updated');
  expect(pdfPages((await guestPdf()).bytes)).toBe(5);
  await page.screenshot({ path: join(shots(), 'share-4-pdf-ready-1440.png') });
  await page.keyboard.press('Escape');
  await expect(sharePop()).toBeHidden();
});

test('5. a slide edited in the editor gets the guests a rebuilt PDF', async () => {
  const before = pdfTime();
  const frame = await frameOf(page);
  const title = frame.locator('h1');
  await title.click();
  await expect(title).toHaveAttribute('contenteditable', /true|plaintext-only/);
  await page.keyboard.press('Control+A');
  await page.keyboard.type(NEW_TITLE);
  await frame.locator('p').click();
  await expect
    .poll(() => readFileSync(join(lib(), 'project', 'slide-1.dc.html'), 'utf8'), { timeout: 20_000 })
    .toContain(NEW_TITLE);
  const edited = statSync(join(lib(), 'project', 'slide-1.dc.html')).mtimeMs;
  await bar('share').click();
  await expect(pdfLine()).toHaveAttribute('data-pdf', 'updating', { timeout: 15_000 });
  await page.screenshot({ path: join(shots(), 'share-5-pdf-updating-1440.png') });
  // The published PDF is built from the deck as it was after the edit.
  await expect.poll(pdfTime, { timeout: 180_000 }).toBeGreaterThanOrEqual(edited);
  expect(pdfTime()).toBeGreaterThan(before);
  await expect(pdfLine()).toHaveAttribute('data-pdf', 'ready', { timeout: 30_000 });
  const got = await guestPdf();
  expect(got.bytes.equals(readFileSync(pdfFile()))).toBe(true);
  expect(pdfPages(got.bytes)).toBe(5);
});

test('6. on a phone the share sheet says the same, quietly', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(600);
  await expect(pdfLine()).toBeVisible();
  await page.screenshot({ path: join(shots(), 'share-6-share-390.png') });
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1440, height: 900 });
});

test('7. the machine CLI saves a slide’s notes: harnessly design notes set', async () => {
  const cli = process.env.E2E_MACHINE_CLI ?? '';
  test.skip(cli === '', 'E2E_MACHINE_CLI names llm-platform’s bin/cli.js');
  const token = readFileSync(join(rt.home, '.harnessly', 'cli-token'), 'utf8').trim();
  const env = { ...process.env, TICKSLY_PORT: new URL(rt.url).port, TICKSLY_TOKEN: token, HOME: rt.home };
  const set = spawnSync(
    process.execPath,
    [cli, 'design', 'notes', 'set', project, SLIDES[1].title, '--file', '-'],
    {
      input: 'Say why one protocol matters.',
      env,
      encoding: 'utf8',
    },
  );
  expect(set.status, set.stderr).toBe(0);
  expect(set.stdout).toContain(`Notes of slide ${pageId(1)}`);
  expect(readFileSync(join(lib(), 'meta', 'notes', `${pageId(1)}.md`), 'utf8')).toBe(
    'Say why one protocol matters.\n',
  );
  const get = spawnSync(process.execPath, [cli, 'design', 'notes', 'get', project, pageId(1)], {
    env,
    encoding: 'utf8',
  });
  expect(get.status, get.stderr).toBe(0);
  expect(get.stdout.trim()).toBe('Say why one protocol matters.');
});
