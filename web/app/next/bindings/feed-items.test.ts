import { describe, expect, it } from 'vitest';
import { ItemsBuilder } from '@/next/bindings/feed-items';
import { applyConvSnapshot, applyPermission, applyTurn } from '@/next/stores/conversation';
import type { Permission, Turn } from '@/next/protocol/v2';

const CONV = 'tab-1';
const TURN = 'c:1#0';

const turn: Turn = {
  id: TURN,
  author: { provider: 'claude', role: null },
  startedAt: 1,
  endedAt: null,
  durationMs: null,
  toolCount: 0,
  stepCount: 0,
  status: 'live',
  failure: null,
  answerEntryId: null,
  files: [],
};

const permission: Permission = {
  id: 'p:1',
  conversationId: CONV,
  turnId: TURN,
  kind: 'tool',
  askedAt: 5,
  tool: 'Bash',
  command: 'go test',
  cwd: null,
  planMd: null,
  options: [{ id: '1', label: 'Yes', scope: 'once' }],
  state: { k: 'open' },
};

describe('feed items', () => {
  it('an open permission without a gate entry stands at the end of its turn', () => {
    applyConvSnapshot(
      CONV,
      'local',
      'replace',
      {
        turns: [turn],
        entries: [],
        beforeTurnId: null,
        now: null,
        queue: { conversationId: CONV, items: [], paused: null, rev: 1 },
        questions: [],
        permissions: [],
        background: [],
        messages: [],
      },
      1,
    );
    applyTurn(CONV, turn);
    const builder = new ItemsBuilder(CONV, 'local');
    const before = builder.snapshot();
    expect(before?.[0]).toMatchObject({ kind: 'turn' });
    applyPermission(CONV, permission);
    builder.invalidate();
    const after = builder.snapshot();
    const item = after?.[0];
    expect(item && item.kind === 'turn' ? item.steps?.map((e) => e.t) : null).toEqual(['gate']);
  });
});
