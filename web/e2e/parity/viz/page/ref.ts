// SPDX-License-Identifier: AGPL-3.0-only
// The reference: the design board's own bundle, mounted the way the board mounts it (a React 18 root in .anx-viz).
import type * as ReactNs from 'react';
import type { Root } from 'react-dom/client';

import { readParams } from './params';
import { chart, makeSource, type VizApi } from './scene';

declare global {
  interface Window {
    React: typeof ReactNs;
    ReactDOM: { createRoot: (el: Element) => Root };
    TicksViz: VizApi;
    __vizMounted?: boolean;
  }
}

const { mode, k } = readParams();
const V = window.TicksViz;
const root = window.ReactDOM.createRoot(document.getElementById('host')!);
root.render(chart(V, window.React.createElement, makeSource(V), k, mode));
window.__vizMounted = true;
