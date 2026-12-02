// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { t } from '@/next/i18n';
import { PHONE_QUERY } from '@/next/ui/use-media';
import SiteView, { type ISiteViewProps } from './site-view';
import SettingsTab from './panel/settings-tab';
import * as settingsApi from './panel/api';
import { useSiteProps } from './panel/use-site-props';
import type { ITweak } from './page-bridge';

const theme: ITweak = {
  name: 'theme',
  label: 'Theme',
  section: '',
  editor: 'enum',
  value: 'dark',
  def: 'light',
  options: [
    { text: 'Dark', value: 'dark' },
    { text: 'Light', value: 'light' },
  ],
  min: null,
  max: null,
  step: null,
};
const noop = () => undefined;
let phone = false;
const observers = new Map<Element, () => void>();

beforeEach(() => {
  phone = false;
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: phone && media === PHONE_QUERY,
    addEventListener: noop,
    removeEventListener: noop,
  }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private callback: () => void) {}
      observe(element: Element) {
        observers.set(element, this.callback);
      }
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  observers.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('switches between a segment and a list using the measured room, keeping selection and option values', () => {
  const change = vi.fn();
  const { container } = render(<SettingsTab controls={[theme]} onChange={change} onReset={noop} />);
  const room = container.querySelector<HTMLElement>('.hx-ds-options')!;
  const strip = screen.getByRole('group', { name: 'Theme' });
  let width = 90;
  vi.spyOn(room, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, width, 26));
  vi.spyOn(strip, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 96, 26));
  act(() => observers.get(room)!());
  expect(strip.hasAttribute('inert')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Theme' }));
  expect(screen.getByRole('option', { name: 'Dark' }).getAttribute('aria-selected')).toBe('true');
  fireEvent.click(screen.getByRole('option', { name: 'Light' }));
  expect(change).toHaveBeenCalledExactlyOnceWith('theme', 'light');
  width = 97;
  act(() => observers.get(room)!());
  expect(strip.hasAttribute('inert')).toBe(false);
  expect(screen.queryByRole('button', { name: 'Theme' })).toBeNull();
  expect(within(strip).getByRole('button', { name: 'Dark', pressed: true })).toBeTruthy();
});

it.each([false, true])(
  'opens page settings over the board and preserves the active sidebar tab (phone %s)',
  (mobile) => {
    phone = mobile;
    const port = { onOffer: vi.fn(), onSend: vi.fn(), change: vi.fn(), reset: vi.fn() };
    const sidebar = { tab: 'versions' as const, open: vi.fn() };
    const props: ISiteViewProps = {
      title: 'Board',
      pages: [{ name: 'Page', path: 'page' }],
      tabs: [{ id: 'tab', hist: ['page'], hi: 0 }],
      tab: 'tab',
      src: '/page',
      error: null,
      reloadKey: 1,
      onNavigate: noop,
      onHistory: noop,
      onReload: noop,
      onCopyLink: noop,
      onRetry: noop,
      onOpenDrawer: noop,
      designPanel: sidebar,
      tweaksPort: port,
    };
    const { container } = render(<SiteView {...props} />);
    const frame = container.querySelector<HTMLIFrameElement>('.hx-site__iframe')!;
    fireEvent.load(frame);
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          source: frame.contentWindow,
          origin: location.origin,
          data: { type: 'tk:tweaks', controls: [theme] },
        }),
      );
    });
    const title = t('next.site.tweaks.title');
    if (mobile) fireEvent.click(screen.getByRole('button', { name: t('next.site.more') }));
    fireEvent.click(screen.getByRole(mobile ? 'menuitemcheckbox' : 'button', { name: title }));
    const dialog = screen.getByRole('dialog', { name: title });
    expect(dialog.closest('.hx-browser__page')).toBeTruthy();
    expect(sidebar.open).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Light' }));
    expect(port.change).toHaveBeenCalledExactlyOnceWith('theme', 'light');
    fireEvent.click(within(dialog).getByRole('button', { name: t('next.ds.settings.reset') }));
    expect(port.reset).toHaveBeenCalledOnce();
    fireEvent.keyDown(within(dialog).getByRole('button', { name: t('next.site.tweaks.close') }), {
      key: 'Escape',
    });
    expect(dialog.dataset.state).toBe('closing');
    expect(sidebar.open).not.toHaveBeenCalled();
  },
);

it('keeps state changes personal to the viewer and the page, never written for everybody', async () => {
  window.localStorage.clear();
  const read = vi.spyOn(settingsApi, 'fetchSiteProps').mockResolvedValue({ page: {} });
  const send = vi.fn();
  const view = renderHook(
    ({ board }) => useSiteProps('m', 'project', board, [{ ...theme, value: 'light' }], send),
    { initialProps: { board: 'page' } },
  );
  await act(async () => {
    await read.mock.results[0].value;
  });
  act(() => view.result.current.change('theme', 'dark'));
  expect(send).toHaveBeenLastCalledWith('theme', 'dark');
  const kept = Object.keys(window.localStorage).filter((k) => k.startsWith('hx-design-state:'));
  expect(kept).toHaveLength(1);
  expect(JSON.parse(window.localStorage.getItem(kept[0])!)).toEqual({ theme: 'dark' });
  // Another page with a control of the same name starts from its own values.
  send.mockClear();
  view.rerender({ board: 'other' });
  expect(send).not.toHaveBeenCalled();
  // Coming back puts this viewer's choice on the page again.
  view.rerender({ board: 'page' });
  expect(send).toHaveBeenLastCalledWith('theme', 'dark');
  act(() => view.result.current.reset());
  expect(Object.keys(window.localStorage).filter((k) => k.startsWith('hx-design-state:'))).toHaveLength(0);
});

const renderPageWithOpeningDevice = () => {
  const sidebar = { tab: 'versions' as const, open: vi.fn() };
  const ui = render(
    <SiteView
      title="Board"
      pages={[{ name: 'Page', path: 'page', defaultDevice: 'fill' }]}
      tabs={[{ id: 'tab', hist: ['page'], hi: 0 }]}
      tab="tab"
      src="/page"
      error={null}
      reloadKey={1}
      onNavigate={noop}
      onHistory={noop}
      onReload={noop}
      onCopyLink={noop}
      onRetry={noop}
      onOpenDrawer={noop}
      designPanel={sidebar}
      tweaksPort={{ onOffer: noop, onSend: noop, change: noop, reset: noop }}
    />,
  );
  return { ...ui, sidebar };
};

it('keeps the saved opening device when the frame reports a different viewport', () => {
  const { container } = renderPageWithOpeningDevice();
  const frame = container.querySelector<HTMLIFrameElement>('.hx-site__iframe')!;
  fireEvent.load(frame);
  act(() => {
    window.dispatchEvent(
      new MessageEvent('message', {
        source: frame.contentWindow,
        origin: location.origin,
        data: { type: 'tk:frame', w: 390, h: 844 },
      }),
    );
  });
  const deviceMenu = screen.getByRole('button', { name: t('next.site.device') });
  fireEvent.click(deviceMenu);
  expect(
    screen.getByRole('menuitemradio', { name: t('next.site.devices.fill') }).getAttribute('aria-checked'),
  ).toBe('true');
});

it('keeps state controls unavailable on a board without states even when it has an opening device', () => {
  const { sidebar } = renderPageWithOpeningDevice();
  const states = screen.getByRole('button', { name: t('next.site.tweaks.title') });
  expect(states.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(states);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(sidebar.open).not.toHaveBeenCalled();
});
