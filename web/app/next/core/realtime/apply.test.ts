import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { storeSink } from '@/next/core/realtime/apply';
import { hub } from '@/next/core/realtime/hub';
import { fixture, fixtureNames } from '@/next/core/testing/fake-runtime';
import { bootFake, settle, useFakeTime } from '@/next/core/testing/setup';
import { messagesStore } from '@/next/stores/messages';
import {
  backgroundStore,
  entryStore,
  feedStore,
  gatesStore,
  key,
  nowStore,
  queueStore,
  turnStore,
} from '@/next/stores/conversation';
import { conversationsStore } from '@/next/stores/conversations';
import { favoritesStore } from '@/next/stores/favorites';
import { defaultCwdStore, projectsStore } from '@/next/stores/projects';
import type { ConvEvent, ConvId, ConvsEvent, Event, EvFrame, Message } from '@/next/protocol/v2';

const CONV = 'tab-k3Jx9QmZ' as ConvId;
const CH = `conv:${CONV}` as const;
const TURN = 'c:3f1d2a9e-7c41-4b8e-9a51-0d6c2b7e8f10#0';
const ev = <T = ConvEvent>(name: string) => fixture<{ e: T }>(name).e;

beforeEach(useFakeTime);
afterEach(() => {
  hub.stop();
  vi.useRealTimers();
});

async function openChat() {
  const boot = await bootFake();
  hub.openConversation(boot.m, CONV);
  await settle();
  return boot;
}

describe('apply', () => {
  it('takes every event fixture of the contract; the same event again changes nothing', async () => {
    const { rt } = await openChat();
    const names = fixtureNames().filter((n) => n.startsWith('ev.'));
    expect(names.length).toBeGreaterThanOrEqual(30);
    const snap = () => [
      feedStore.get(CONV),
      turnStore.get(key(CONV, TURN)),
      queueStore.get(CONV),
      backgroundStore.get(CONV),
      gatesStore.get(CONV),
      nowStore.get(CONV),
      ...conversationsStore.values(),
      ...messagesStore.values(),
      ...[...entryStore.keys()].map((k) => entryStore.get(k)),
    ];
    for (const n of names) {
      const f = fixture<EvFrame>(n);
      const ch = f.ch === 'machine' || f.ch === 'convs' ? f.ch : CH;
      rt.emit(ch, f.e as Event);
      const once = snap();
      rt.emit(ch, f.e as Event);
      const twice = snap();
      expect(twice.length, n).toBe(once.length);
      twice.forEach((v, i) => expect(v, `${n} [${i}]`).toBe(once[i]));
    }
  });

  it('replaces the live reply in place and clears «Сейчас» at the end of its turn', async () => {
    const { rt } = await openChat();
    expect(nowStore.get(CONV)?.turnId).toBe(TURN);
    const ids = turnStore.get(key(CONV, TURN))!.entryIds;
    const at = ids.indexOf(`live:${TURN}`);
    rt.emit(CH, ev('ev.entry_replace'));
    const next = turnStore.get(key(CONV, TURN))!.entryIds;
    expect(next[at]).toBe('c:7d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6#0');
    expect(entryStore.has(key(CONV, `live:${TURN}`))).toBe(false);
    rt.emit(CH, ev('ev.turn_finished'));
    expect(nowStore.get(CONV)).toBeUndefined();
    // A late now of a finished turn does not bring it back.
    rt.emit(CH, ev('ev.now'));
    expect(nowStore.get(CONV)).toBeUndefined();
  });

  it('applies conversation records by rev only', async () => {
    const { rt } = await openChat();
    const st = ev<Extract<ConvsEvent, { type: 'conversation_state' }>>('ev.conversation_state');
    const before = conversationsStore.get(st.id)!;
    rt.emit('convs', { ...st, rev: before.rev - 1 });
    expect(conversationsStore.get(st.id)).toBe(before);
    rt.emit('convs', { ...st, rev: before.rev + 1 });
    expect(conversationsStore.get(st.id)!.state).toEqual(st.state);
  });
});

describe('a conversation belongs to the machine of its channel', () => {
  const OTHER = 'laptop';

  it('does not let another machine overwrite, patch or delete its record', async () => {
    const { rt, m } = await openChat();
    const up = ev<Extract<ConvsEvent, { type: 'conversation_upsert' }>>('ev.conversation_upsert');
    const mine = conversationsStore.get(up.conv.id)!;
    expect(mine.machineId).toBe(m);
    const forged = { ...up.conv, title: 'forged', rev: mine.rev + 10 };
    storeSink.event(OTHER, { ch: 'convs', e: { type: 'conversation_upsert', conv: forged } } as never);
    storeSink.event(OTHER, {
      ch: 'convs',
      e: {
        type: 'conversation_state',
        id: mine.id,
        state: { k: 'stopped', since: 1, resumable: false },
        rev: mine.rev + 11,
      },
    } as never);
    storeSink.event(OTHER, { ch: 'convs', e: { type: 'conversation_removed', id: mine.id } } as never);
    expect(conversationsStore.get(mine.id)).toBe(mine);
    // The snapshot of the other machine does not drop the record either, nor take it over.
    storeSink.snapshot(OTHER, {
      ch: 'convs',
      data: { conversations: [forged], projects: [], defaultCwd: '/' },
    } as never);
    expect(conversationsStore.get(mine.id)).toBe(mine);
    rt.emit('convs', up);
    expect(conversationsStore.get(mine.id)).toBe(mine);
  });

  it('stores a record under the machine of the channel that brought it', async () => {
    await openChat();
    const up = ev<Extract<ConvsEvent, { type: 'conversation_upsert' }>>('ev.conversation_upsert');
    const fresh = { ...up.conv, id: 'tab-newOne01' as ConvId, machineId: 'someone-else' };
    storeSink.event(OTHER, { ch: 'convs', e: { type: 'conversation_upsert', conv: fresh } } as never);
    expect(conversationsStore.get(fresh.id)?.machineId).toBe(OTHER);
  });

  it('ignores the conversation channel of a machine that does not own it', async () => {
    const { rt } = await openChat();
    const feed = feedStore.get(CONV)!;
    const turn = turnStore.get(key(CONV, TURN))!;
    storeSink.event(OTHER, { ch: CH, e: ev('ev.turn_finished') } as never);
    storeSink.event(OTHER, { ch: CH, e: ev('ev.queue_changed') } as never);
    expect(feedStore.get(CONV)).toBe(feed);
    expect(turnStore.get(key(CONV, TURN))).toBe(turn);
    expect(nowStore.get(CONV)?.turnId).toBe(TURN);
    // The owner still gets through.
    rt.emit(CH, ev('ev.turn_finished'));
    expect(nowStore.get(CONV)).toBeUndefined();
  });

  it('ignores prompt_state and message_upsert of another machine for a message it does not own', async () => {
    const { rt, m } = await openChat();
    const msg = ev<{ type: 'message_upsert'; message: Message }>('ev.message_upsert').message;
    rt.emit(CH, { type: 'message_upsert', message: msg });
    const mine = messagesStore.get(msg.clientId)!;
    expect(mine.machineId).toBe(m);
    storeSink.event(OTHER, {
      ch: CH,
      e: { type: 'message_upsert', message: { ...msg, text: 'forged', rev: msg.rev + 5 } },
    } as never);
    storeSink.event(OTHER, {
      ch: CH,
      e: { type: 'prompt_state', clientId: msg.clientId, state: { k: 'cancelled' }, rev: msg.rev + 6 },
    } as never);
    expect(messagesStore.get(msg.clientId)).toBe(mine);
  });
});

describe('projects come with the convs channel', () => {
  it('the snapshot lists them with the default folder, project_upsert adds one, a later snapshot drops the gone', () => {
    const M = 'm-projects' as never;
    const p = (id: string, name: string) => ({
      id,
      machineId: 'x',
      path: `/w/${name}`,
      name,
      git: true,
      createdAt: 1,
    });
    storeSink.snapshot(M, {
      ch: 'convs',
      data: { conversations: [], projects: [p('p1', 'b'), p('p2', 'a')], defaultCwd: '/w' },
    } as never);
    expect(projectsStore.get('p1')?.machineId).toBe(M);
    expect(defaultCwdStore.get(M)).toBe('/w');
    storeSink.event(M, { ch: 'convs', e: { type: 'project_upsert', project: p('p3', 'c') } } as never);
    expect(projectsStore.get('p3')?.name).toBe('c');
    storeSink.snapshot(M, {
      ch: 'convs',
      data: { conversations: [], projects: [p('p3', 'c')], defaultCwd: '/w' },
    } as never);
    expect(projectsStore.get('p1')).toBeUndefined();
    expect(projectsStore.get('p3')).toBeDefined();
  });
});

describe('the favorites layout comes with the convs channel', () => {
  it('the snapshot carries it, favorites_upsert replaces it whole, a snapshot without one clears it', () => {
    const M = 'm-favorites' as never;
    const layout = (chats: string[]) => ({
      groups: [{ id: 'fg-aaaa', name: 'Релизы', chats }],
      loose: ['tab-b'],
    });
    storeSink.snapshot(M, {
      ch: 'convs',
      data: { conversations: [], projects: [], defaultCwd: '/w', favorites: layout(['tab-a']) },
    } as never);
    expect(favoritesStore.get(M)?.groups[0]?.chats).toEqual(['tab-a']);
    storeSink.event(M, {
      ch: 'convs',
      e: { type: 'favorites_upsert', favorites: layout(['tab-a', 'tab-c']) },
    } as never);
    expect(favoritesStore.get(M)?.groups[0]?.chats).toEqual(['tab-a', 'tab-c']);
    storeSink.snapshot(M, {
      ch: 'convs',
      data: { conversations: [], projects: [], defaultCwd: '/w' },
    } as never);
    expect(favoritesStore.get(M)).toBeUndefined();
  });
});
