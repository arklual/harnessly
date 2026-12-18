// @vitest-environment jsdom
// The sidebar's «Входящие» layout (folder-prefs.ts `layout`): one list across the projects, what waits for the person on
// top, the chats at work in «Работают», the project named on the row; the switch on the list's label goes back.
import { cleanup, fireEvent, render } from '@testing-library/react';
import { createRef, type ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PortalContext } from '@/next/ui/portal';
import InboxProject from '@/next/features/sidebar/inbox-project';
import Sidebar from '@/next/features/sidebar/sidebar';
import { FOLDER_DEFAULTS, setFolderPrefs } from '@/next/features/sidebar/folder-prefs';
import {
  CHAT_STATUS,
  NO_FAVORITES,
  SIDEBAR_VIEW,
  type ISidebarChat,
  type TChatStatus,
} from '@/next/features/sidebar/types';

afterEach(cleanup);

beforeAll(() => {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  Element.prototype.animate = vi.fn() as unknown as Element['animate'];
});

beforeEach(() => setFolderPrefs({ ...FOLDER_DEFAULTS, layout: 'inbox' }));

const NOW = 10 * 86_400_000;
const chat = (
  id: string,
  at: number,
  status: TChatStatus,
  projectId: string | null = null,
): ISidebarChat => ({
  id,
  title: id,
  status,
  pinned: false,
  projectId,
  createdAt: NOW - at,
  lastPromptAt: NOW - at,
  lastActivityAt: NOW - at,
  terminal: true,
  canStopTerminal: true,
});

const host = createRef<HTMLDivElement>();
const draw = (chats: readonly ISidebarChat[]): ReactNode => (
  <PortalContext value={host}>
    <div ref={host} />
    <Sidebar
      brand="harnessly"
      chats={chats}
      projects={[{ id: 'p1', name: 'harnessly' }]}
      favorites={NO_FAVORITES}
      loadError={null}
      currentId={null}
      view={SIDEBAR_VIEW.chat}
      now={NOW}
      person={null}
      machine={null}
      otherMachines={[]}
      unread={false}
      notificationsOpen={false}
      searchOpen={false}
      more={[]}
      profile={[]}
      actions={{ onNewProject: () => undefined }}
      onOpen={() => undefined}
      onNewChat={() => undefined}
      onSearch={() => undefined}
      onNotifications={() => undefined}
      onToggleRail={() => undefined}
      onCloseDrawer={() => undefined}
    />
  </PortalContext>
);

const rowsOf = (section: string): string =>
  [...document.querySelectorAll(`[data-inbox="${section}"] [data-chat]`)]
    .map((el) => (el as HTMLElement).dataset.chat)
    .join(' ');

const CHATS = [
  chat('quiet', 1000, CHAT_STATUS.none, 'p1'),
  chat('asks', 5000, CHAT_STATUS.question),
  chat('busy', 3000, CHAT_STATUS.thinking, 'p1'),
];

describe('the inbox layout of the sidebar', () => {
  it('lists the chats across the projects, what needs the person on top', () => {
    render(draw(CHATS));
    expect(rowsOf('attention')).toBe('asks');
    expect(rowsOf('working')).toBe('busy');
    expect(rowsOf('recent')).toBe('quiet');
    expect(document.querySelector('[aria-label="Projects"], [aria-label="Проекты"]')).toBeNull();
    expect(document.querySelector('[data-chat="quiet"] .hx-item__tag')?.textContent).toBe('harnessly');
  });

  it('keeps the chats at work among the recent without the Working section', () => {
    setFolderPrefs({ working: false });
    render(draw(CHATS));
    expect(rowsOf('working')).toBe('');
    expect(rowsOf('recent')).toBe('quiet busy');
  });

  it('goes back to the project folders from the switch on the label', () => {
    render(draw(CHATS));
    const toFolders = document.querySelector<HTMLElement>('.hx-inbox .hx-nav__add');
    if (!toFolders) throw new Error('no switch');
    fireEvent.click(toFolders);
    expect(document.querySelector('.hx-inbox')).toBeNull();
    expect(document.querySelector('[data-chat="quiet"] .hx-item__tag')).toBeNull();
  });
});

it('settles a row, shows the same archive in folders and restores it', () => {
  render(draw(CHATS));
  const click = (selector: string) => {
    const el = document.querySelector<HTMLElement>(selector);
    if (!el) throw new Error(selector);
    fireEvent.click(el);
  };
  expect(document.querySelector('[data-inbox="working"]')?.getAttribute('aria-expanded')).toBe('false');
  click('[data-chat="asks"] [data-settle]');
  expect(rowsOf('attention')).toBe('');
  click('.hx-inbox .hx-nav__add');
  click('[data-inbox="archived"] button');
  expect(rowsOf('archived')).toBe('asks');
  click('[data-chat="asks"] [data-settle]');
  expect(document.querySelector('[data-inbox="archived"]')).toBeNull();
  expect(document.querySelector('[data-chat="asks"]')).toBeTruthy();
});

it('snoozes from the row and can bring it back early', async () => {
  const view = render(draw(CHATS));
  fireEvent.click(view.container.querySelector('[data-chat="quiet"] [data-snooze]')!);
  const option = await view.findByRole('dialog');
  fireEvent.click(option.querySelector('.hx-cmenu__item')!);
  expect(rowsOf('recent')).toBe('');
  fireEvent.click(view.container.querySelector('[data-inbox="later"] button')!);
  expect(rowsOf('later')).toBe('quiet');
  fireEvent.click(view.container.querySelector('[data-inbox="later"] [data-settle]')!);
  expect(rowsOf('recent')).toBe('quiet');
});

it('filters a long project list and picks the first match on Enter', async () => {
  const pick = vi.fn();
  const projects = Array.from({ length: 100 }, (_, i) => ({ id: String(i), name: 'Project ' + i }));
  const view = render(
    <PortalContext value={host}>
      <div ref={host} />
      <InboxProject selected={null} projects={projects} pick={pick} create={vi.fn()} />
    </PortalContext>,
  );
  fireEvent.click(view.getByRole('button'));
  const input = await view.findByRole('textbox');
  fireEvent.change(input, { target: { value: 'project 93' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(pick).toHaveBeenCalledWith('93');
});
