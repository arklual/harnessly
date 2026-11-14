// SPDX-License-Identifier: AGPL-3.0-only
import type { Mode } from './scene';

/** What a parity page shows, from its query: ?theme=dark&mode=teams&k=0 */
export function readParams(): { theme: 'light' | 'dark'; mode: Mode; k: number } {
  const q = new URLSearchParams(location.search);
  const theme = q.get('theme') === 'light' ? 'light' : 'dark';
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle('dark', theme === 'dark');
  return { theme, mode: q.get('mode') === 'compare' ? 'compare' : 'teams', k: Number(q.get('k') ?? 0) };
}
