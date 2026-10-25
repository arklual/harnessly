// @vitest-environment jsdom
// A subagent's row in the right column is quiet: name, state with the time, model and depth; nothing of its steps.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { pinLocale } from '@/next/i18n';
import BackgroundPanel from '@/next/features/background/background-panel';
import type { BackgroundTask, ConvId } from '@/next/protocol/v2';

beforeAll(() => pinLocale('en'));
afterEach(cleanup);

const NOW = 10_000_000;
const NONE: ReadonlySet<string> = new Set();

const agent = (patch: Partial<BackgroundTask>): BackgroundTask => ({
  id: 'a1',
  conversationId: 'tab-x' as ConvId,
  kind: 'subagent',
  title: 'Harden peer envelope',
  startedAt: NOW - 133_000,
  endedAt: null,
  status: 'running',
  devServer: false,
  stoppable: true,
  outputPath: null,
  model: 'sonnet-5-5',
  effort: 'high',
  last: 'Bash · cd /home/coder/workspace/harnessly',
  ...patch,
});

const draw = (tasks: BackgroundTask[]) =>
  render(
    <BackgroundPanel tasks={tasks} recap={null} shown now={NOW} stopping={NONE} onStop={() => undefined} />,
  );

describe('BackgroundPanel subagent rows', () => {
  it('shows the model and depth, not the current tool', () => {
    const { container } = draw([agent({})]);
    expect(screen.getByText('Harden peer envelope')).toBeTruthy();
    expect(container.querySelector('.hx-bg__on')?.textContent).toContain('Sonnet');
    expect(container.querySelector('.hx-bg__last')).toBeNull();
    expect(container.textContent).not.toContain('Bash');
  });

  it('says how long a finished one took, without its last words', () => {
    const { container } = draw([agent({ status: 'done', endedAt: NOW, last: 'Конверт ужесточён' })]);
    expect(container.querySelector('.hx-bg__state')?.textContent).toMatch(/2 min 13 s/);
    expect(container.textContent).not.toContain('Конверт');
  });

  it('keeps a command its own line', () => {
    const { container } = draw([agent({ kind: 'command', title: 'npm run dev', last: 'ready in 412 ms' })]);
    expect(container.querySelector('.hx-bg__last')?.textContent).toBe('ready in 412 ms');
  });
});
