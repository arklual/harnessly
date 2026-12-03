// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { OPEN_URL_VIEW, openInAgentBrowser } from './open-in-agent-browser';
import { chatPaneOf } from '@/next/stores/pane-state';
import type { MachineId } from '@/next/protocol/v2';

const machine = 'm1' as MachineId;

afterEach(() => localStorage.clear());

describe('openInAgentBrowser', () => {
  it("opens the chat's agent browser, once, and asks it for the address", () => {
    openInAgentBrowser(machine, 'c-open-1', 'https://mail.example.com/');
    const pane = chatPaneOf('c-open-1');
    expect(pane.open).toBe(true);
    expect(pane.tabs.filter((tab) => tab.kind === 'agent-browser')).toHaveLength(1);
    expect(pane.active).toBe(pane.tabs.find((tab) => tab.kind === 'agent-browser')?.id);
    expect(pane.view[OPEN_URL_VIEW]).toMatchObject({ url: 'https://mail.example.com/' });

    openInAgentBrowser(machine, 'c-open-1', 'https://docs.example.com/');
    const again = chatPaneOf('c-open-1');
    expect(again.tabs.filter((tab) => tab.kind === 'agent-browser')).toHaveLength(1);
    expect(again.view[OPEN_URL_VIEW]).toMatchObject({ url: 'https://docs.example.com/' });
  });
});
