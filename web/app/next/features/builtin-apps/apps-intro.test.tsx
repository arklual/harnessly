// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef, type ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IInstalledApp } from '@/next/features/app-views/api';
import { pinLocale, t } from '@/next/i18n';
import { PortalContext } from '@/next/ui/portal';
import AppsIntro from './apps-intro';
import BuiltInRows from './builtin-rows';
import { builtInApps, introSeen, type IBuiltInApp } from './model';

beforeAll(() => pinLocale('ru'));
beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const host = createRef<HTMLDivElement>();
const inRoot = (ui: ReactNode) =>
  render(
    <PortalContext.Provider value={host}>
      <div className="hx-root" ref={host} />
      {ui}
    </PortalContext.Provider>,
  );
const settle = () => act(() => void vi.advanceTimersByTime(2000));

const installed = (id: string, more: Partial<IInstalledApp> = {}) =>
  ({ id, name: id, env: true, ...more }) as IInstalledApp;
const boards: IBuiltInApp = {
  id: 'harnessly.boards',
  key: 'boards',
  icon: 'shapes',
  on: true,
  locked: false,
};
const docs: IBuiltInApp = { id: 'harnessly.docs', key: 'docs', icon: 'file-text', on: true, locked: false };

describe('builtInApps', () => {
  it('names only the apps the environment installed, with the person’s switch and the pin', () => {
    expect(builtInApps(null)).toEqual([]);
    expect(builtInApps([installed('acme.kit')])).toEqual([]);
    // The person's own install of an app with this id is not the organization's.
    expect(builtInApps([installed('harnessly.boards', { env: false })])).toEqual([]);
    expect(
      builtInApps([
        installed('harnessly.docs', { muted: true }),
        installed('harnessly.boards', { locked: true }),
      ]),
    ).toEqual([
      { ...boards, locked: true },
      { ...docs, on: false },
    ]);
  });
});

describe('AppsIntro', () => {
  it('comes once when the person has an app, opens it and is not shown again', () => {
    const onOpen = vi.fn();
    const first = inRoot(<AppsIntro ready apps={[boards, docs]} onOpen={onOpen} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    settle();
    expect(screen.getByRole('heading').textContent).toBe(t('next.apps.builtin.intro.title'));
    fireEvent.click(screen.getByText(t('next.apps.builtin.docs.open')));
    expect(onOpen).toHaveBeenCalledWith(docs);
    expect(introSeen()).toBe(true);
    // It leaves with its closing state, then is gone.
    expect(screen.getByRole('dialog').dataset.state).toBe('closing');
    settle();
    expect(screen.queryByRole('dialog')).toBeNull();
    first.unmount();

    inRoot(<AppsIntro ready apps={[boards, docs]} onOpen={onOpen} />);
    settle();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does not come without an app, and offers only the apps the person has', () => {
    const none = inRoot(<AppsIntro ready apps={[]} onOpen={() => {}} />);
    settle();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(introSeen()).toBe(false);
    none.unmount();

    inRoot(<AppsIntro ready apps={[boards]} onOpen={() => {}} />);
    settle();
    expect(screen.getByText(t('next.apps.builtin.boards.open'))).toBeTruthy();
    expect(screen.queryByText(t('next.apps.builtin.docs.open'))).toBeNull();
    fireEvent.click(screen.getByText(t('next.apps.builtin.ok')));
    expect(introSeen()).toBe(true);
  });

  it('waits for «Что нового» to go', () => {
    const news = document.createElement('div');
    news.className = 'hx-news';
    document.body.append(news);
    inRoot(<AppsIntro ready apps={[boards]} onOpen={() => {}} />);
    settle();
    expect(screen.queryByRole('dialog')).toBeNull();
    news.remove();
    settle();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

describe('BuiltInRows', () => {
  it('puts an app on or takes it off with one button, and has none for a pinned app', async () => {
    vi.useRealTimers();
    const onSwitch = vi.fn(() => Promise.resolve());
    render(<BuiltInRows apps={[boards, { ...docs, on: false }]} onSwitch={onSwitch} />);
    fireEvent.click(screen.getByText(t('next.apps.builtin.remove')));
    expect(onSwitch).toHaveBeenCalledWith(boards, false);
    await act(async () => {});
    fireEvent.click(screen.getByText(t('next.apps.builtin.add')));
    expect(onSwitch).toHaveBeenLastCalledWith({ ...docs, on: false }, true);
    await act(async () => {});
    cleanup();

    render(<BuiltInRows apps={[{ ...boards, locked: true }]} onSwitch={onSwitch} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
