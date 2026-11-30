import { expect, test } from '@playwright/test';
import { SEEN_ALL } from '../app/next/features/whats-new/seen';
import { startRuntime } from './runtime';

test('an ordinary site link opens from chat on the device, not on the agent machine', async ({ page }) => {
  const rt = await startRuntime({ env: { RUNTIME_WEB_FEATURES: 'chats,unified-connections' } });
  try {
    const site = 'https://device-site.test';
    const address = `${site}/report?view=weekly%2Fteam#section`;
    const blocked = `${site}/blocked`;
    const requests: { url: string; referer?: string }[] = [];
    const resolutions: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname.endsWith('/open')) resolutions.push(url.searchParams.get('ref') ?? '');
    });
    await page.context().route(`${site}/**`, async (route) => {
      const { referer } = route.request().headers();
      const url = route.request().url();
      requests.push({ url, referer });
      await route.fulfill({
        contentType: 'text/html',
        headers: url === blocked ? { 'X-Frame-Options': 'DENY' } : {},
        body: url === blocked ? '<h1>Do not frame this page</h1>' : '<h1>Weekly fixture report</h1>',
      });
    });
    await page.addInitScript((seen) => localStorage.setItem('hx:whats-new', seen), SEEN_ALL);
    await page.goto(rt.url);
    const setup = page.getByTestId('setup-form');
    await setup.locator('input[name=password]').fill('correct horse');
    await setup.locator('input[name=confirm]').fill('correct horse');
    await setup.locator('button[type=submit]').click();
    const input = page.locator('.hx-composer__input');
    await input.fill(`See [Weekly report](${address}) and [Restricted page](${blocked}).`);
    await input.press('Enter');

    const feed = page.locator('.hx-feed');
    const pane = page.locator('.hx-device-site');
    const original = pane.getByRole('link', { name: 'Open original link' });
    const viewer = pane.frameLocator('iframe');
    const framed = viewer.frameLocator('iframe');
    await feed.getByText('Weekly report', { exact: true }).click();
    await expect(framed.getByRole('heading', { name: 'Weekly fixture report' })).toBeVisible();
    await expect(original).toHaveAttribute('href', address);
    await expect(original).toHaveAttribute('target', '_blank');
    await expect(pane.locator('iframe').first()).toHaveAttribute('src', /\/__hl\/device-frame\.html#/);
    await expect(framed.locator('body').evaluate(() => location.hash)).resolves.toBe('#section');
    expect(requests).toEqual([{ url: address.split('#')[0], referer: undefined }]);
    await pane.getByRole('button', { name: 'Try again' }).click();
    await expect.poll(() => requests.length).toBe(2);
    await page.screenshot({ path: test.info().outputPath('device-site-desktop.png') });

    await page.setViewportSize({ width: 390, height: 844 });
    // The mobile pane is a sheet over the chat; close it before using the next chat link.
    await page.getByRole('button', { name: 'Back to chat', exact: true }).click({ timeout: 10_000 });
    await feed.getByText('Restricted page', { exact: true }).click();
    await expect.poll(() => requests.some((request) => request.url === blocked)).toBe(true);
    await expect(original).toHaveAttribute('href', blocked);
    await expect(viewer.locator('iframe')).toBeVisible();
    await expect(framed.getByRole('heading', { name: 'Do not frame this page' })).toHaveCount(0);
    const fresh = page.context().waitForEvent('page');
    await original.click();
    const outside = await fresh;
    await expect(outside.getByRole('heading', { name: 'Do not frame this page' })).toBeVisible();
    await outside.close();
    await page.screenshot({ path: test.info().outputPath('device-site-phone.png') });
    expect(resolutions.filter((ref) => ref.startsWith(site))).toEqual([]);
  } finally {
    await rt.stop();
  }
});
