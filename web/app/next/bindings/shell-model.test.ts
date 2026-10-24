import { describe, expect, it } from 'vitest';
import { choiceOf } from '@/next/bindings/shell-model';
import type { MachineView } from '@/next/stores/machines';
import type { Machine } from '@/next/protocol/v2';

const view = (reach: Machine['reach'], runtime: MachineView['runtime']): MachineView => ({
  machine: {
    id: 'dev-department',
    name: 'ticksly-dev-department',
    host: 'ticksly-dev-department',
    reach,
    lastSeenAt: null,
    runtime: null,
    agents: [],
  },
  runtime,
  epoch: null,
  features: [],
  limits: null,
});

describe('the other machines of the card', () => {
  it('a machine that is fine says nothing under its name, not its host', () => {
    expect(choiceOf(view('online', 'v2'))).toMatchObject({ off: false, note: '' });
  });

  it('a machine that does not answer or runs an old runtime says so at once, and cannot be chosen', () => {
    const away = choiceOf(view('unreachable', 'unknown'));
    const old = choiceOf(view('online', 'outdated'));
    expect(away.off).toBe(true);
    expect(away.note).not.toBe('');
    expect(old.off).toBe(true);
    expect(old.note).not.toBe('');
    expect(old.note).not.toBe(away.note);
  });
});
