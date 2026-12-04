import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const NEXT_ROOT = join(__dirname, '..');
const ICONS_CSS = readFileSync(join(__dirname, 'icons.css'), 'utf8');
const VALID_ICONS = new Set([...ICONS_CSS.matchAll(/\[data-i='([^']+)'\]/g)].map((m) => m[1]));

const walkTs = (dir: string, out: string[] = []): string[] => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkTs(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.includes('.test.')) out.push(full);
  }
  return out;
};

describe('icons.css coverage', () => {
  it('defines every literal <Icon name="…"> used in next/', () => {
    const missing: string[] = [];
    for (const file of walkTs(NEXT_ROOT)) {
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(/<Icon\b[^>]*\bname=['"]([^'"]+)['"]/g)) {
        if (!VALID_ICONS.has(m[1])) missing.push(`${relative(NEXT_ROOT, file)}: ${m[1]}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('defines every icon prop and *_ICON map entry in settings/', () => {
    const files = [
      ...walkTs(join(NEXT_ROOT, 'features/settings')),
      ...walkTs(join(NEXT_ROOT, 'bindings')).filter((f) => f.includes('/settings')),
    ];
    const missing: string[] = [];
    for (const file of files) {
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(/\b(?:icon|navIcon|statusIcon)\s*[:=]\s*['"]([a-z0-9-]+)['"]/g)) {
        if (!VALID_ICONS.has(m[1])) missing.push(`${relative(NEXT_ROOT, file)}: ${m[1]}`);
      }
      for (const block of src.matchAll(/const\s+\w*ICON\w*[^{]*=\s*\{([^}]+)\}/gi)) {
        for (const m of block[1].matchAll(/:\s*['"]([a-z0-9-]+)['"]/g)) {
          if (!VALID_ICONS.has(m[1])) missing.push(`${relative(NEXT_ROOT, file)}: ${m[1]}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
