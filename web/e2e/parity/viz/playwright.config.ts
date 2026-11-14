// SPDX-License-Identifier: AGPL-3.0-only
import { defineConfig } from '@playwright/test';

// Pixel parity of @viz against the design board's own bundle. Needs no runtime: a Vite server serves both pages.
//   BOARD_DIR   the board's project folder (required)
//   DS_DIR      the folder name of the board's design system under _ds/ (default: the first one)
//   VENDOR_DIR  a folder with react.production.min.js and react-dom.production.min.js of React 18.3
//   PARITY_OUT  where the comparison PNGs go
const port = Number(process.env.PARITY_PORT ?? 18577);

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  timeout: 180_000,
  workers: 1,
  reporter: [['list']],
  webServer: {
    command: `node_modules/.bin/vite --config e2e/parity/viz/vite.config.ts --port ${port} --strictPort`,
    cwd: new URL('../../..', import.meta.url).pathname,
    url: `http://127.0.0.1:${port}/ref.html`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    channel: process.env.PW_CHANNEL ?? 'chrome',
    headless: true,
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  },
});
