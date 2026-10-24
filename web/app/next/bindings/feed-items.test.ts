import { describe, expect, it } from 'vitest';
import { ItemsBuilder } from '@/next/bindings/feed-items';
import { applyConvSnapshot, applyPermission, applyTurn } from '@/next/stores/conversation';
import { applyMessage, applyPromptState } from '@/next/stores/messages';
import type { Message, Permission, Turn } from '@/next/protocol/v2';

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

const loaded = (messages: Message[]) =>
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
      messages,
    },
    1,
  );

const steered = (state: Message['state'], rev: number): Message => ({
  clientId: 'm-steer',
  conversationId: CONV,
  text: 'also check the logs',
  attachments: [],
  mode: 'steer',
  kind: 'prompt',
  createdAt: 10,
  attempts: 0,
  state,
  rev,
});

describe('a steered message in the feed', () => {
  it("is handed while it waits in the agent's queue, and not once the agent read it", () => {
    loaded([]);
    applyMessage('local', steered({ k: 'in-input', wait: { slowAt: 13, deadlineAt: 1_000_000 } }, 1));
    const builder = new ItemsBuilder(CONV, 'local');
    const out = builder.snapshot()?.find((item) => item.kind === 'outgoing');
    expect(out?.kind === 'outgoing' ? out.message.handed : null).toBe(true);

    applyPromptState(CONV, 'local', 'm-steer', { k: 'accepted', entryId: 'c:2#0' }, 2);
    builder.invalidate();
    const read = builder.snapshot()?.find((item) => item.kind === 'outgoing');
    expect(read?.kind === 'outgoing' ? read.message.handed : null).toBe(false);
  });
});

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

describe('a turn a subagent woke', () => {
  it('has the agent as its woke entry, not as a step or a prompt', () => {
    applyConvSnapshot(
      CONV,
      'local',
      'replace',
      {
        turns: [{ ...turn, status: 'done', stepCount: 1 }],
        entries: [
          {
            id: TURN,
            turnId: TURN,
            at: 1,
            rev: 1,
            t: 'subagent',
            agentId: 'a77',
            agentType: 'ci',
            description: 'Speed up CI',
            status: 'done',
            model: null,
            durationMs: null,
            output: { text: 'Cut 12 minutes.', truncated: null },
          },
        ],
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
    const item = new ItemsBuilder(CONV, 'local').snapshot()?.[0];
    expect(item).toMatchObject({ kind: 'turn', prompt: null, woke: { agentId: 'a77' }, steps: [] });
  });
});
