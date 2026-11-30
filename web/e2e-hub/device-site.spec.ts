import { expect, test } from '@playwright/test';
import { SEEN_ALL } from '../app/next/features/whats-new/seen';
import { startStack } from './stack';

// The standalone runtime test cannot catch a missing viewer route on the workspace served by the hub.
test.skip((process.env.E2E_CELL ?? 'dev') !== 'dev', 'the fleet workspace viewer is checked in the dev cell');
test('a chat link in the hub workspace opens on the device', async ({ page }) => {
  test.setTimeout(240_000);
  const stack = await startStack('dev', { HUB_FEATURES_DEFAULT: 'ui.hx,runtime.fleet' });
  try {
    await page.addInitScript((seen) => localStorage.setItem('hx:whats-new', seen), SEEN_ALL);
    await page.goto(`${stack.hub}/signin`);
    const email = 'owner@example.com';
    await page.locator('input[type=email]').fill(email);
    const sent = page.getByRole('button', { name: 'Получить код' });
    await sent.click();
    const otp = page.locator('.hxa__otp input').first();
    await expect(otp).toBeVisible();
    await expect
      .poll(() => {
        try {
          return stack.emailCode(email);
        } catch {
          return '';
        }
      })
      .toMatch(/^\d+$/);
    await otp.fill(stack.emailCode(email));
    await page.waitForURL((u) => !u.pathname.endsWith('/signin'));

    const me = await page.request.get(`${stack.hub}/api/me`);
    expect(me.ok()).toBe(true);
    let space = ((await me.json()) as { spaces: { id: string }[] }).spaces[0]?.id;
    if (!space) {
      const created = await page.request.post(`${stack.hub}/api/spaces`, {
        headers: { Origin: stack.hub },
        data: { name: 'Main' },
      });
      expect(created.ok()).toBe(true);
      space = ((await created.json()) as { space: { id: string } }).space.id;
    }
    const ticket = await page.request.post(`${stack.hub}/api/spaces/${space}/machines/codes`, {
      headers: { Origin: stack.hub },
      data: { profile: 'full', confirmFull: true },
    });
    expect(ticket.ok()).toBe(true);
    const { code } = (await ticket.json()) as { code: string };
    const { machineId } = await stack.registerMachine({
      code,
      name: 'device-box',
      runtimeEnv: { RUNTIME_WEB_FEATURES: 'chats,unified-connections' },
    });
    await expect
      .poll(async () => {
        const response = await page.request.get(`${stack.hub}/api/machines/${machineId}`);
        return response.ok() ? (await response.json()).machine.status : response.status();
      })
      .toBe('online');

    const address = 'https://device-site.test/report?view=weekly#summary';
    const loads: { url: string; referer?: string }[] = [];
    const opened: string[] = [];
    page.on('request', (r) => {
      if (new URL(r.url()).pathname.endsWith('/open')) opened.push(r.url());
    });
    await page.route('https://device-site.test/**', async (route) => {
      loads.push({ url: route.request().url(), referer: route.request().headers().referer });
      await route.fulfill({ contentType: 'text/html', body: '<h1>Device fixture report</h1>' });
    });
    const fresh = page.getByRole('button', { name: /new chat|новый чат/i }).first();
    await expect(async () => {
      await page.goto(`${stack.hub}/agents/`);
      await expect(fresh).toBeVisible({ timeout: 10_000 });
    }).toPass({ timeout: 60_000 });
    await fresh.click();
    const input = page.locator('.hx-composer__input');
    await input.fill(`See [Weekly report](${address}).`);
    await input.press('Enter');
    await page.waitForURL(/\/agents\/c\//);
    const reply = page.locator('.hx-feed p').filter({ hasText: 'Fake agent reply: See' }).first();
    const link = reply.getByText('Weekly report', { exact: true });
    const viewerResponse = page.waitForResponse(
      (r) => new URL(r.url()).pathname === '/agents/__hl/device-frame.html',
    );
    await link.click();
    expect((await viewerResponse).status()).toBe(200);
    const pane = page.locator('.hx-device-site');
    await expect(
      pane
        .frameLocator('iframe')
        .frameLocator('iframe')
        .getByRole('heading', { name: 'Device fixture report' }),
    ).toBeVisible();
    await expect(pane.locator('a')).toHaveAttribute('href', address);
    expect(loads).toEqual([{ url: address.split('#')[0], referer: undefined }]);
    expect(
      opened.filter((url) => new URL(url).searchParams.get('ref')?.includes('device-site.test')),
    ).toEqual([]);
    await page.screenshot({ path: test.info().outputPath('workspace-device-site.png') });
  } finally {
    await stack.stop();
  }
});
