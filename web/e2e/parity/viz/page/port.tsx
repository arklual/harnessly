// SPDX-License-Identifier: AGPL-3.0-only
// The port: the same scene against @viz, mounted into the same host.
import '@fontsource-variable/inter';
import './anx.css';

import { createElement } from 'react';
import { createRoot } from 'react-dom/client';

import * as V from '@viz';

import { readParams } from './params';
import { chart, makeSource, type VizApi } from './scene';

declare global {
  interface Window {
    __vizMounted?: boolean;
  }
}

const { mode, k } = readParams();
const api = V as unknown as VizApi;
createRoot(document.getElementById('host')!).render(chart(api, createElement, makeSource(api), k, mode));
window.__vizMounted = true;
