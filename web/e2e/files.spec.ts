import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, type Page, test } from '@playwright/test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

import { startRuntime, type Runtime } from './runtime';

// A file beside the chat, on the real runtime: it opens in its own view in the pane, what the person edits reaches the disk,
// what they select stands above the field and goes to the agent with the message, and the agent can point at a place.
let rt: Runtime;
let page: Page;

const WORKBOOK = (rows: string) =>
  zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    'xl/workbook.xml': strToU8(
      '<workbook><sheets><sheet name="Sales" sheetId="1" r:id="rId1"/><sheet name="Total" sheetId="2" r:id="rId2"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
    ),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet><sheetData>${rows}</sheetData></worksheet>`),
    'xl/worksheets/sheet2.xml': strToU8(
      '<worksheet><sheetData><row r="1"><c r="A1"><f>SUM(Sales!A1:A3)</f></c></row></sheetData></worksheet>',
    ),
  });

const PDF = () => {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '<< /Length 57 >>\nstream\nBT /F1 24 Tf 72 700 Td (A clause of the contract) Tj ET\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const at: number[] = [];
  objects.forEach((object, index) => {
    at.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const table = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of at) body += `${String(offset).padStart(10, '0')} 00000 n \n`;
  return `${body}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`;
};

const project = () => join(rt.home, 'project');
const composer = () => page.locator('.hx-stage .hx-composer__input');
const chip = () => page.locator('.hx-attach[data-kind="quote"]');
const pane = () => page.locator('.hx-pane');

const show = async (file: string, place?: string) => {
  const conv = new URL(page.url()).pathname.split('/').pop() ?? '';
  const legacy = await page.request.get(`${rt.url}/api/v2/conversations/${conv}/legacy`);
  expect(legacy.ok()).toBe(true);
  const { sessionName } = (await legacy.json()) as { sessionName: string };
  const token = readFileSync(join(rt.home, '.harnessly', 'cli-token'), 'utf8').trim();
  const asked = await page.request.post(`${rt.url}/api/cli/panel`, {
    headers: { 'x-cli-token': token },
    data: {
      session: sessionName,
      command: { kind: 'open', tab: 'files', target: join(project(), file), ...(place ? { place } : {}) },
    },
  });
  expect(asked.ok()).toBe(true);
  // An open pane takes a new file in behind what the person is on.
  const tab = pane().locator('.hx-tab').filter({ hasText: file });
  await expect(tab).toBeVisible({ timeout: 30_000 });
  await tab.click();
};

const cell = (row: number, column: number) =>
  pane().locator(`.hx-cells__cell[data-row="${row}"][data-column="${column}"]`);

/** What the agent was told, from the transcript the stand-in writes. */
const toldAgent = () => {
  const root = join(rt.home, '.claude', 'projects');
  return readdirSync(root, { recursive: true })
    .map(String)
    .filter((name) => name.endsWith('.jsonl'))
    .map((name) => readFileSync(join(root, name), 'utf8'))
    .join('\n');
};

test.beforeAll(async ({ browser }) => {
  rt = await startRuntime({ env: { RUNTIME_WEB_FEATURES: 'chats,design' } });
  const rows = [1, 2, 3].map(
    (n) => `<row r="${n}"><c r="A${n}"><v>${n * 10}</v></c><c r="B${n}"><f>A${n}*2</f></c></row>`,
  );
  writeFileSync(join(project(), 'sales.xlsx'), WORKBOOK(rows.join('')));
  writeFileSync(join(project(), 'list.csv'), 'name;sum\r\nann;1\r\n');
  writeFileSync(join(project(), 'contract.pdf'), PDF());
  page = await browser.newPage();
  await page.goto(`${rt.url}/`);
  const setup = page.getByTestId('setup-form');
  await setup.locator('input[name=password]').fill('correct horse');
  await setup.locator('input[name=confirm]').fill('correct horse');
  await setup.locator('button[type=submit]').click();
  await page.locator('.hx-composer__input').fill('hello agent');
  await page.locator('.hx-composer__input').press('Enter');
  await expect(page).toHaveURL(/\/c\/[^/]+$/);
  await expect(page.locator('.hx-feed').getByText('hello agent', { exact: true })).toBeVisible();
});

test.afterAll(async () => {
  await page?.close();
  await rt?.stop();
});

test('a spreadsheet opens in the pane, counts its formulas, and an edit reaches the disk', async () => {
  await show('sales.xlsx');
  await expect(cell(0, 0)).toHaveText('10', { timeout: 30_000 });
  // The file came with no values for its formulas.
  await expect(cell(2, 1)).toHaveText('60');

  await cell(0, 0).click();
  await page.keyboard.type('15');
  await page.keyboard.press('Enter');
  await expect(cell(0, 1)).toHaveText('30');
  await expect(pane().locator('.hx-cells__state')).toHaveText('Saved', { timeout: 15_000 });

  const saved = unzipSync(readFileSync(join(project(), 'sales.xlsx')));
  const sheet = strFromU8(saved['xl/worksheets/sheet1.xml']);
  expect(sheet).toMatch(/<c r="A1"[^>]*><v>15<\/v>/);
  expect(sheet).toMatch(/<c r="B2"[^>]*><f>A2\*2<\/f>/);
});

test('the agent writes the file while it stands open: it shows, and the person’s edit goes on top of it', async () => {
  const written = () =>
    strFromU8(unzipSync(readFileSync(join(project(), 'sales.xlsx')))['xl/worksheets/sheet1.xml']);
  const agentWrites = (a2: number) => {
    const zip = unzipSync(readFileSync(join(project(), 'sales.xlsx')));
    const sheet = strFromU8(zip['xl/worksheets/sheet1.xml']).replace(
      /(<c r="A2"[^>]*>)<v>[^<]*<\/v>/,
      `$1<v>${a2}</v>`,
    );
    writeFileSync(
      join(project(), 'sales.xlsx'),
      zipSync({ ...zip, 'xl/worksheets/sheet1.xml': strToU8(sheet) }),
    );
  };
  agentWrites(222);
  await expect(cell(1, 0)).toHaveText('222', { timeout: 15_000 });

  // Written in the moment before the look: the save finds out, and takes the edit onto what is there now.
  agentWrites(333);
  await cell(2, 0).click();
  await page.keyboard.type('44');
  await page.keyboard.press('Enter');
  await expect(pane().locator('.hx-cells__state')).toHaveText('Saved', { timeout: 15_000 });
  await expect(pane().locator('.hx-cells__conflict')).toHaveCount(0);
  await expect.poll(written).toMatch(/<c r="A2"[^>]*><v>333<\/v>/);
  expect(written()).toMatch(/<c r="A3"[^>]*><v>44<\/v>/);
  await expect(cell(1, 0)).toHaveText('333');
});

test('an earlier state of the file comes back from its history', async () => {
  await pane().locator('.hx-history__open').click();
  const rows = page.locator('.hx-history__row');
  await expect(rows.first()).toBeVisible();
  // The oldest is the file as it first opened.
  await rows.last().click();
  await expect(cell(0, 0)).toHaveText('10', { timeout: 15_000 });
  await expect(cell(2, 1)).toHaveText('60');
});

test('a CSV keeps how it was written', async () => {
  await show('list.csv');
  await expect(cell(1, 0)).toHaveText('ann', { timeout: 30_000 });
  await cell(1, 1).click();
  await page.keyboard.type('2');
  await page.keyboard.press('Enter');
  await expect(pane().locator('.hx-cells__state')).toHaveText('Saved', { timeout: 15_000 });
  expect(readFileSync(join(project(), 'list.csv'), 'utf8')).toBe('name;sum\r\nann;2\r\n');
});

test('what is selected stands above the field, and goes to the agent with the message once', async () => {
  await show('sales.xlsx');
  await expect(cell(0, 0)).toBeVisible({ timeout: 30_000 });
  await cell(0, 0).click();
  await page.keyboard.down('Shift');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.up('Shift');
  await expect(chip()).toContainText('sales.xlsx · Sales!A1:A2');

  await composer().fill('double these');
  await composer().press('Enter');
  await expect(chip()).toHaveCount(0);
  await expect(page.locator('.hx-feed').getByText('double these', { exact: true })).toBeVisible();
  await expect.poll(toldAgent, { timeout: 60_000 }).toContain('kind=\\"file\\"');
  const told = toldAgent();
  expect(told).toContain('Sales!A1:A2');
  expect(told).toContain('sales.xlsx');
  expect(told).toContain('sum ');

  // Dismissed, it does not go.
  await cell(1, 1).click();
  await expect(chip()).toContainText('Sales!B2');
  await chip().locator('.hx-attach__x').click();
  await expect(chip()).toHaveCount(0);
  await composer().fill('nothing selected');
  await composer().press('Enter');
  await expect(page.locator('.hx-feed').getByText('nothing selected', { exact: true })).toBeVisible();
  await page.waitForTimeout(500);
  expect(toldAgent()).not.toContain('Sales!B2');
});

test('the agent points at a place, and that is no selection of the person’s', async () => {
  await show('sales.xlsx', 'Total!A1');
  const focused = pane().locator('.hx-cells__cell[data-focus="true"]');
  await expect(focused).toHaveAttribute('data-row', '0', { timeout: 30_000 });
  await expect(pane().locator('.hx-cells__tab[aria-selected="true"]')).toHaveText('Total');
  await expect(pane().locator('.hx-cells__address')).toHaveText('A1');
  await expect(chip()).toHaveCount(0);
});

test('a passage of a PDF goes with its page, and stays when the person goes to the field', async () => {
  await show('contract.pdf');
  const text = pane().locator('.hx-pdf__text span').first();
  await expect(text).toBeVisible({ timeout: 30_000 });
  await text.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  });
  await expect(chip()).toContainText('contract.pdf · p. 1');
  await composer().click();
  await page.waitForTimeout(500);
  await expect(chip()).toContainText('contract.pdf · p. 1');
  await composer().fill('explain the clause');
  await composer().press('Enter');
  await expect.poll(toldAgent, { timeout: 60_000 }).toContain('A clause of the contract');
});
