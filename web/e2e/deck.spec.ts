// A deck (a Designly project of the kind `slides`) end to end on a standalone runtime: the editor, notes, a comment,
// the show, the share popover, the guest page of a link and the exports, then the phone. The gateway of the guest
// link is a small stand-in of its own (it signs the runtime's public token the way the gateway does and serves the
// guest app with its config); the share links are answered by a stand-in of the gateway's access routes.
import { execFileSync } from 'node:child_process';
import { createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, type Frame, type Page, test } from '@playwright/test';

import { freePort, type Runtime, startRuntime } from './runtime';

const PASSWORD = 'correct horse';
/** The pair's secret of the runtime: the guest gateway's stand-in signs the public token with a key derived from it. */
const SECRET = randomBytes(24).toString('hex');
const TAG = 'harnessly-design';

const SLIDES = [
  { title: 'Cover', head: 'Acme quarterly review', body: 'Where we are and where we go' },
  { title: 'Statement', head: 'One protocol for every service', body: 'Keys stay with the team' },
  { title: 'List one', head: 'What changed', body: 'Faster builds, fewer steps' },
  { title: 'List two', head: 'What is next', body: 'Exports, sharing, recording' },
  { title: 'Cards', head: 'Thank you', body: 'Questions welcome' },
];

const slideFile = (s: (typeof SLIDES)[number]) => `<!doctype html>
<html><head><meta charset="utf-8"><script src="./support.js"></script></head>
<body>
<x-dc>
<helmet><link rel="stylesheet" href="deck-theme.css"><style>
html,body{margin:0}
.slide{position:relative;width:1920px;height:1080px;background:var(--deck-bg);color:var(--deck-ink);font-family:var(--deck-font)}
.slide>h1{position:absolute;left:134px;top:192px;width:1400px;font-size:88px;line-height:1.08;margin:0}
.slide>p{position:absolute;left:134px;top:480px;width:1200px;font-size:40px;margin:0;color:var(--deck-mute)}
</style></helmet>
<main class="slide">
  <h1 data-block="Title">${s.head}</h1>
  <p data-block="Body">${s.body}</p>
</main>
</x-dc>
</body></html>
`;

const ULID = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const pageId = (i: number) => `01JDECK0000000000000000${ULID[i + 1]}${ULID[i + 1]}Z`.slice(0, 26);

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/** The token the gateway signs for a link's read of the project (HS256 under the derived key, 60 s). */
const publicToken = (project: string) => {
  const key = Buffer.from(hkdfSync('sha256', SECRET, 'harnessly', 'design-public/v1', 32));
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'HS256' }));
  const body = b64url(JSON.stringify({ prj: project, aud: `${TAG}-public`, iat: now, exp: now + 60 }));
  const sig = b64url(createHmac('sha256', key).update(`${head}.${body}`).digest());
  return `${head}.${body}.${sig}`;
};

test.describe.configure({ mode: 'serial' });

let rt: Runtime;
let page: Page;
let project = '';
/** The guest gateway's stand-in: /s/<token>[/app|/f|/m|/comments|/seen]. */
let gateway: Server;
let gatewayUrl = '';
/** The links the share popover made (the gateway's access routes, stubbed in the page). */
const links: Record<string, unknown>[] = [];
const guestComments: Record<string, unknown>[] = [];

const runtimePath = (path: string) =>
  `/agents/api/platform/design-public/${encodeURIComponent(project)}${path}`;

/** One request to the runtime's public read with a fresh token; the answer piped to `res` (or its body returned). */
const fromRuntime = (path: string, headers: Record<string, string> = {}) =>
  new Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: Buffer }>(
    (ok, fail) => {
      const u = new URL(rt.url);
      const req = request(
        {
          hostname: u.hostname,
          port: u.port,
          path: runtimePath(path),
          headers: { ...headers, 'x-harnessly-design-token': publicToken(project) },
        },
        (res) => {
          const parts: Buffer[] = [];
          res.on('data', (c: Buffer) => parts.push(c));
          res.on('end', () =>
            ok({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(parts) }),
          );
        },
      );
      req.on('error', fail);
      req.end();
    },
  );

const startGateway = async () => {
  const port = await freePort();
  gateway = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://gateway.test');
    const m = /^\/s\/([^/]+)(?:\/(app|f|m|comments|seen|index\.json)(\/.*)?)?$/.exec(url.pathname);
    if (!m) {
      res.statusCode = 404;
      res.end('not found');
      return;
    }
    const [, token, section, rest] = m;
    const link = links.find((l) => l.token === token);
    if (!link) {
      res.statusCode = 404;
      res.end('no link');
      return;
    }
    const pipe = async (path: string) => {
      const range = req.headers.range;
      const got = await fromRuntime(path, range ? { range } : {});
      const type = got.headers['content-type'];
      res.writeHead(got.status, {
        ...(typeof type === 'string' ? { 'Content-Type': type } : {}),
        ...(typeof got.headers['content-range'] === 'string'
          ? { 'Content-Range': got.headers['content-range'] }
          : {}),
        ...(typeof got.headers['accept-ranges'] === 'string'
          ? { 'Accept-Ranges': got.headers['accept-ranges'] }
          : {}),
        // The runtime gzips text even for `identity` (the gateway passes the coding on, as here).
        ...(typeof got.headers['content-encoding'] === 'string'
          ? { 'Content-Encoding': got.headers['content-encoding'] }
          : {}),
      });
      res.end(got.body);
    };
    if (section === 'app') return pipe(`/_app${rest ?? '/'}`);
    if (section === 'f') return pipe(rest ?? '/');
    if (section === 'm') return pipe(`/__media${rest ?? '/'}`);
    if (section === 'seen') {
      res.statusCode = 204;
      res.end();
      return;
    }
    if (section === 'comments') {
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'POST') {
        const parts: Buffer[] = [];
        for await (const c of req) parts.push(c as Buffer);
        const input = JSON.parse(Buffer.concat(parts).toString('utf8')) as Record<string, unknown>;
        const made = {
          id: guestComments.length + 1,
          ...input,
          at: new Date().toISOString(),
          resolved: false,
        };
        guestComments.push(made);
        res.statusCode = 201;
        res.end(JSON.stringify(made));
        return;
      }
      res.end(JSON.stringify({ comments: guestComments }));
      return;
    }
    const index = await fromRuntime('');
    if (section === 'index.json') {
      res.setHeader('Content-Type', 'application/json');
      res.end(index.body);
      return;
    }
    const shell = await fromRuntime('/_app/index.html');
    const html = shell.body.toString('utf8');
    const idx = JSON.parse(index.body.toString('utf8')) as Record<string, unknown>;
    const config = {
      v: 1,
      token,
      title: idx.title,
      rights: link.rights,
      expiresAt: null,
      view: link.view ?? null,
      kind: idx.kind ?? null,
      deck: idx.deck ?? null,
      boards: idx.boards,
      filesBase: `/s/${token}/f/`,
      commentsUrl: `/s/${token}/comments`,
    };
    const head = /<head(?:\s[^>]*)?>/i.exec(html);
    if (!head) throw new Error('the guest shell has no head');
    const at = head.index + head[0].length;
    const close = html.search(/<\/head\s*>/i);
    const data = `<script id="guest-config" type="application/json">${JSON.stringify(config).replace(/</g, '\\u003c')}</script>`;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(
      `${html.slice(0, at)}<base href="/s/${token}/app/">${html.slice(at, close)}${data}${html.slice(close)}`,
    );
  });
  await new Promise<void>((ok) => gateway.listen(port, '127.0.0.1', ok));
  gatewayUrl = `http://127.0.0.1:${port}`;
};

/** The gateway's access routes of the owner (the project's access, its share links), answered in the page. */
const stubAccess = async (p: Page) => {
  await p.route('**/design/access/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const path = url.pathname.replace(/\/$/, '');
    if (path.endsWith('/guest-comments')) return json(200, []);
    if (path.endsWith('/shares') && req.method() === 'GET') return json(200, links);
    if (path.endsWith('/shares') && req.method() === 'POST') {
      const input = (req.postDataJSON() ?? {}) as Record<string, unknown>;
      const token = randomBytes(12).toString('base64url');
      const link = {
        id: `l${links.length + 1}`,
        token,
        title: input.title ?? '',
        url: `${gatewayUrl}/s/${token}`,
        rights: input.rights ?? 'view',
        expiresAt: null,
        revokedAt: null,
        createdAt: new Date().toISOString(),
        opens: 0,
        comments: 0,
        view: input.view ?? null,
        pages: input.pages ?? null,
        version: input.version ?? 'latest',
      };
      links.push(link);
      return json(201, link);
    }
    const one = /\/shares\/([^/]+)$/.exec(path);
    if (one && req.method() === 'PATCH') {
      const link = links.find((l) => l.id === one[1]);
      if (!link) return json(404, { error: 'no link' });
      Object.assign(link, req.postDataJSON() ?? {});
      return json(200, link);
    }
    if (one && req.method() === 'DELETE') {
      const link = links.find((l) => l.id === one[1]);
      if (link) link.revokedAt = new Date().toISOString();
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith('/log')) return json(200, []);
    return json(200, {
      role: 'owner',
      owner: 'ann@example.org',
      ownerName: 'Ann',
      team: 'none',
      canManage: true,
      editorsCanShare: false,
      request: null,
      people: [],
      invites: [],
      requests: [],
    });
  });
};

const frameOf = async (p: Page, slot = 'iframe.hx-deck__frame'): Promise<Frame> => {
  const handle = await p.locator(slot).last().elementHandle({ timeout: 30_000 });
  const frame = await handle?.contentFrame();
  if (!frame) throw new Error(`no frame in ${slot}`);
  return frame;
};

test.beforeAll(async ({ browser }) => {
  const root = mkdtempSync(join(tmpdir(), 'hs-deck-e2e-'));
  const secretFile = join(root, 'secret');
  writeFileSync(secretFile, SECRET);
  rt = await startRuntime({
    root,
    env: {
      RUNTIME_WEB_FEATURES: 'chats,design',
      AGENT_SECRET_FILE: secretFile,
      RUNTIME_DESIGN_CHROME: process.env.RUNTIME_DESIGN_CHROME ?? '/usr/bin/google-chrome',
    },
  });
  await startGateway();
  page = await browser.newPage({ acceptDownloads: true });
  await stubAccess(page);
});

test.afterAll(async () => {
  await page?.close();
  await new Promise((ok) => gateway?.close(ok));
  await rt?.stop();
});

test('1. a deck made over the API opens in the editor with its five slides', async () => {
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
  expect(project).not.toBe('');

  // The agent's work, written as its CLI would: five boards and their pages.
  const lib = join(rt.home, 'project', 'design-artifacts', project);
  SLIDES.forEach((s, i) => {
    const file = `slide-${i + 1}.dc.html`;
    writeFileSync(join(lib, 'project', file), slideFile(s));
    writeFileSync(
      join(lib, 'meta', 'pages', `${pageId(i)}.json`),
      JSON.stringify({ id: pageId(i), title: s.title, file, w: 1920, h: 1080, order: i + 1 }),
    );
  });
  expect(JSON.parse(readFileSync(join(lib, 'meta', 'deck.json'), 'utf8')).v).toBe(1);

  await page.goto(`${rt.url}/agents/designly/${project}`);
  await expect(page.locator('.hx-deck')).toBeVisible({ timeout: 30_000 });
  const frame = await frameOf(page);
  await expect(frame.locator('h1')).toHaveText(SLIDES[0].head, { timeout: 30_000 });
  await page.screenshot({ path: join(process.env.E2E_SHOTS ?? tmpdir(), 'deck-1-editor.png') });
});

const shots = () => process.env.E2E_SHOTS ?? tmpdir();
const lib = () => join(rt.home, 'project', 'design-artifacts', project);
const deck = () => page.locator('.hx-deck');
const bar = (k: string) => page.locator(`.hx-deck__bar [data-k="${k}"]`);
const NEW_TITLE = 'Acme yearly review';

test('2. a title edited in place on the slide is saved into the board and stays after a reload', async () => {
  const frame = await frameOf(page);
  const title = frame.locator('h1');
  await title.click();
  await expect(title).toHaveAttribute('contenteditable', /true|plaintext-only/);
  await page.keyboard.press('Control+A');
  await page.keyboard.type(NEW_TITLE);
  // Leaving the text saves it.
  await frame.locator('p').click();
  await expect
    .poll(() => readFileSync(join(lib(), 'project', 'slide-1.dc.html'), 'utf8'), { timeout: 20_000 })
    .toContain(NEW_TITLE);
  await page.reload();
  await expect((await frameOf(page)).locator('h1')).toHaveText(NEW_TITLE, { timeout: 30_000 });
});

test('3. the notes typed under the slide are saved for that slide', async () => {
  const notes = page.getByRole('textbox', { name: 'Speaker notes for slide 1' });
  await notes.click();
  await page.keyboard.type('Welcome everyone, this is the yearly review of Acme.');
  await page.locator('.hx-deck__stage').click({ position: { x: 4, y: 4 } });
  const file = join(lib(), 'meta', 'notes', `${pageId(0)}.md`);
  await expect
    .poll(() => {
      try {
        return readFileSync(file, 'utf8');
      } catch {
        return '';
      }
    })
    .toContain('yearly review of Acme');
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Speaker notes for slide 1' })).toContainText(
    'yearly review of Acme',
    { timeout: 30_000 },
  );
});

test('4. a comment picked on the slide is kept with its place and counted on the Comments tab', async () => {
  await bar('comment').click();
  await expect(deck()).toHaveAttribute('data-pick', '1');
  const frame = await frameOf(page);
  await frame.locator('p').click();
  const text = page.getByRole('textbox', { name: 'Comment text' });
  await expect(text).toBeVisible();
  await text.fill('Make the subtitle bigger');
  await page.getByRole('button', { name: 'Send', exact: true }).last().click();
  const dir = join(lib(), 'meta', 'comments');
  await expect
    .poll(() => {
      try {
        return readdirSync(dir).filter((f) => f.endsWith('.json')).length;
      } catch {
        return 0;
      }
    })
    .toBe(1);
  const saved = JSON.parse(readFileSync(join(dir, readdirSync(dir)[0]), 'utf8')) as Record<string, unknown>;
  expect(saved.text).toBe('Make the subtitle bigger');
  expect(saved.page).toBe(pageId(0));
  expect(saved.resolved).toBe(false);
  await expect(page.getByRole('tab', { name: /Comments/ })).toContainText('1');
  await page.screenshot({ path: join(shots(), 'deck-4-comment.png') });
});

test('5. the show steps through the slides and goes back to the editor', async () => {
  await bar('show').click();
  await expect(deck()).toHaveAttribute('data-screen', 'show');
  const where = deck().getByText(/^\d \/ 5$/);
  await page.keyboard.press('ArrowRight');
  await expect(where).toHaveText('2 / 5');
  await expect.poll(async () => (await frameOf(page)).locator('h1').textContent()).toBe(SLIDES[1].head);
  await page.keyboard.press('ArrowRight');
  await expect(where).toHaveText('3 / 5');
  await page.keyboard.press('ArrowLeft');
  await expect(where).toHaveText('2 / 5');
  await expect.poll(async () => (await frameOf(page)).locator('h1').textContent()).toBe(SLIDES[1].head);
  await page.screenshot({ path: join(shots(), 'deck-5-show.png') });
  await page.keyboard.press('Escape');
  await expect(deck()).toHaveAttribute('data-screen', 'edit');
});

let guestUrl = '';

test('6. the share popover makes a link for anyone, with the PDF published for guests', async () => {
  await bar('share').click();
  const pop = page.getByRole('dialog', { name: 'Share' });
  await expect(pop).toBeVisible();
  await pop.getByRole('radio', { name: 'Anyone with the link' }).click();
  await expect(pop.locator('.hx-deck-share__link')).toBeVisible({ timeout: 90_000 });
  expect(links).toHaveLength(1);
  guestUrl = String(links[0].url);
  expect(guestUrl).toContain(`${gatewayUrl}/s/`);
  await page.screenshot({ path: join(shots(), 'deck-6-share.png') });
  // The PDF a guest may download is published beside the deck.
  await expect
    .poll(() => {
      try {
        return readFileSync(join(lib(), '.media', 'published', 'deck.pdf'))
          .subarray(0, 5)
          .toString();
      } catch {
        return '';
      }
    })
    .toBe('%PDF-');
  await page.keyboard.press('Escape');
  await expect(pop).toBeHidden();
});

test('7. the guest opens the link and steps through the slides', async ({ browser }) => {
  const guest = await browser.newPage();
  const errors: string[] = [];
  guest.on('pageerror', (e) => errors.push(e.message));
  try {
    await guest.goto(guestUrl);
    const handle = await guest.locator('iframe').first().elementHandle({ timeout: 30_000 });
    const frame = await handle?.contentFrame();
    if (!frame) throw new Error('no slide on the guest page');
    await expect(frame.locator('h1')).toHaveText(NEW_TITLE, { timeout: 30_000 });
    // The board ran: no error of its script on the guest page.
    expect(errors).toEqual([]);
    await guest.screenshot({ path: join(shots(), 'deck-7-guest-1440.png') });
    await guest.keyboard.press('ArrowRight');
    await expect
      .poll(async () => {
        const h = await guest.locator('iframe').last().elementHandle();
        return (await h?.contentFrame())?.locator('h1').textContent();
      })
      .toBe(SLIDES[1].head);
    await guest.setViewportSize({ width: 390, height: 844 });
    await guest.waitForTimeout(600);
    await guest.screenshot({ path: join(shots(), 'deck-7-guest-390.png') });
  } finally {
    await guest.close();
  }
});

const exported = async (item: string) => {
  await bar('more').click();
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 120_000 }),
    page.getByRole('menuitem', { name: new RegExp(`^${item}`) }).click(),
  ]);
  const path = await download.path();
  return { name: download.suggestedFilename(), bytes: readFileSync(path) };
};

test('8. the deck exports as a PDF of five pages and as a PPTX of five slides with the edited title', async () => {
  const pdf = await exported('PDF');
  expect(pdf.name).toMatch(/\.pdf$/);
  expect(pdf.bytes.subarray(0, 5).toString()).toBe('%PDF-');
  expect(pdf.bytes.toString('latin1').match(/\/Type\s*\/Page\b/g)).toHaveLength(5);

  const pptx = await exported('PowerPoint');
  expect(pptx.name).toMatch(/\.pptx$/);
  const dir = mkdtempSync(join(tmpdir(), 'hs-deck-pptx-'));
  writeFileSync(join(dir, 'deck.pptx'), pptx.bytes);
  const names = execFileSync('unzip', ['-Z1', join(dir, 'deck.pptx')])
    .toString()
    .split('\n');
  expect(names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))).toHaveLength(5);
  const first = execFileSync('unzip', ['-p', join(dir, 'deck.pptx'), 'ppt/slides/slide1.xml']).toString();
  expect(first).toContain(NEW_TITLE);
  const notes = names.filter((n) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(n));
  expect(notes.length).toBeGreaterThan(0);
  const said = notes.map((n) => execFileSync('unzip', ['-p', join(dir, 'deck.pptx'), n]).toString()).join('');
  expect(said).toContain('yearly review of Acme');
});

test('9. on a phone the editor edits a text in a sheet, shows the notes in a sheet and counts the comments', async ({
  browser,
}) => {
  const phone = await browser.newContext({
    storageState: await page.context().storageState(),
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const p = await phone.newPage();
  try {
    await stubAccess(p);
    await p.goto(`${rt.url}/agents/designly/${project}`);
    const dock = p.locator('.hx-deck-mdock');
    await expect(dock).toBeVisible({ timeout: 30_000 });
    await expect(dock.getByRole('button', { name: 'Comments' })).toContainText('1');
    // The deck opens on the slide the show ended on (the second); the pager goes back to the first.
    await expect
      .poll(async () => (await frameOf(p)).locator('h1').textContent(), { timeout: 30_000 })
      .toBe(SLIDES[1].head);
    await p.getByRole('button', { name: 'Previous slide' }).tap();
    await expect.poll(async () => (await frameOf(p)).locator('h1').textContent()).toBe(NEW_TITLE);
    await p.waitForTimeout(500);
    const frame = await frameOf(p);
    await p.screenshot({ path: join(shots(), 'deck-9-phone.png') });

    // A tap on a text opens its sheet: the agent's field and «Done».
    await frame.locator('h1').tap();
    const edit = p.getByRole('dialog', { name: /^Edit: / });
    await expect(edit).toBeVisible();
    await p.screenshot({ path: join(shots(), 'deck-9-phone-edit.png') });
    await edit.getByRole('button', { name: 'Done' }).tap();
    await expect(edit).toBeHidden();

    // The notes under the slide open in their sheet with the text.
    await p.getByRole('button', { name: 'Notes for slide 1: edit' }).tap();
    const notes = p.getByRole('dialog', { name: 'Notes for slide 1' });
    await expect(notes).toBeVisible();
    await expect(notes.getByRole('textbox', { name: 'Notes text' })).toHaveValue(/yearly review of Acme/);
    await p.screenshot({ path: join(shots(), 'deck-9-phone-notes.png') });
    await notes.getByRole('button', { name: 'Done' }).tap();
    await expect(notes).toBeHidden();
  } finally {
    await phone.close();
  }
});
