import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The tests run without CSS and jsdom lays nothing out, so the rail's one axis is checked in its rules. The geometry
// itself (every mark, icon, the bell and the avatar centred ±0.5px) is measured on ?dev=shell&rail=1 (HRN-1440).
const shell = readFileSync(join(__dirname, '../../styles/shell.css'), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
);

/** The declarations of the rule whose selector is exactly `selector`. */
const ruleOf = (selector: string): string => {
  const at = shell.indexOf(`${selector} {`);
  expect(at, selector).toBeGreaterThanOrEqual(0);
  return shell.slice(shell.indexOf('{', at) + 1, shell.indexOf('}', at));
};

describe('the folded sidebar keeps one axis', () => {
  it('scrolls its list without a bar, which would narrow the rows and move their marks off the axis', () => {
    expect(ruleOf(".hx-app[data-side='closed'] .hx-sidebar__list")).toMatch(/scrollbar-width:\s*none/);
    expect(ruleOf(".hx-root.hx-app[data-side='closed'] .hx-sidebar__list::-webkit-scrollbar")).toMatch(
      /display:\s*none/,
    );
  });

  it('drops the nested lists’ indent, so a chat of any depth stands in the same column', () => {
    const kids = ruleOf(".hx-app[data-side='closed'] :is(.hx-nav__kids, .hx-tree__kids) > div");
    expect(kids).toMatch(/margin-left:\s*0/);
    expect(kids).toMatch(/padding-left:\s*0/);
    expect(kids).toMatch(/border-left-width:\s*0/);
    expect(ruleOf(".hx-app[data-side='closed'] .hx-item[data-launch]")).toMatch(/margin-left:\s*0/);
  });

  it('puts a chat’s mark in the middle of its row, so the open chat’s light is centred round it', () => {
    const mark = ruleOf(".hx-app[data-side='closed'] .hx-item__mark");
    expect(mark).toMatch(/left:\s*50%/);
    expect(mark).toMatch(/margin-left:\s*-9px/);
  });
});
