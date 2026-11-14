// SPDX-License-Identifier: AGPL-3.0-only
import { createReadStream, existsSync, readdirSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

// The parity pages: page/ref.html mounts the reference bundle of the design board, page/port.html mounts @viz.
// BOARD_DIR is the board's project folder (its lib/ and _ds/), VENDOR_DIR holds react.production.min.js and
// react-dom.production.min.js of React 18 that the reference bundle expects as globals.
const board = process.env.BOARD_DIR ?? '';
if (!board)
  throw new Error('Set BOARD_DIR to the design board project folder (the one holding lib/ and _ds/).');
const vendor = process.env.VENDOR_DIR ?? '';
/** The design-system folder under _ds/ (its name carries a build id): DS_DIR, else the first one there. */
const dsDir = process.env.DS_DIR ?? readdirSync(join(board, '_ds'))[0] ?? 'ds';
const web = fileURLToPath(new URL('../../..', import.meta.url));

const TYPES: Record<string, string> = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
};

/** Serves the board's files under /board and the React 18 builds under /vendor, read only. */
const files = (): Plugin => ({
  name: 'parity-files',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const url = decodeURIComponent((req.url ?? '').split('?')[0] ?? '');
      let file: string | null = null;
      if (url.startsWith('/board/')) {
        // `ds` stands for the board's design-system folder, whose real name carries a build id.
        const rel = url.slice('/board/'.length).replace(/^_ds\/ds\//, `_ds/${dsDir}/`);
        file = join(board, normalize(rel).replace(/^(\.\.[/\\])+/, ''));
      } else if (url.startsWith('/vendor/') && vendor) {
        file = join(vendor, normalize(url.slice('/vendor/'.length)).replace(/^(\.\.[/\\])+/, ''));
      }
      if (!file || !existsSync(file) || !statSync(file).isFile()) return next();
      res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
      createReadStream(file).pipe(res);
    });
  },
});

export default defineConfig({
  root: fileURLToPath(new URL('./page', import.meta.url)),
  publicDir: false,
  cacheDir: process.env.PARITY_CACHE ?? join(web, 'node_modules/.vite-parity'),
  plugins: [react(), files()],
  resolve: { alias: { '@viz': join(web, 'viz') } },
  server: { fs: { allow: [web, board] }, host: '127.0.0.1' },
});
