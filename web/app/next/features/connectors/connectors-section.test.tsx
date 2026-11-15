// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readConnectorConn, readSpec } from '@/next/features/connectors/api';
import ConnectorsSection, {
  type IConnectorsSectionProps,
} from '@/next/features/connectors/connectors-section';
import { pinLocale } from '@/next/i18n';

beforeAll(() => {
  pinLocale('en');
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});
afterEach(cleanup);

// The RSS connector's Spec as GET <platform>/connectors answers it (internal/connectors/rss), plus a mail one with a
// choice and a secret field.
const rss = readSpec({
  id: 'rss',
  kind: 'feed',
  title: { en: 'RSS or Atom feed', ru: 'Лента RSS или Atom' },
  summary: { en: 'New posts of a blog' },
  fields: [
    { id: 'url', type: 'url', label: { en: 'Feed address' }, placeholder: 'https://example.com/feed.xml' },
    { id: 'every', type: 'number', label: { en: 'Check every, minutes' }, optional: true, default: '30' },
  ],
});
const mail = readSpec({
  id: 'imap',
  kind: 'mail',
  title: { en: 'Mail (IMAP)' },
  fields: [
    {
      id: 'security',
      type: 'choice',
      label: { en: 'Security' },
      choices: [
        { value: 'tls', label: { en: 'TLS' } },
        { value: 'starttls', label: { en: 'STARTTLS' } },
      ],
    },
    { id: 'password', type: 'password', secret: true, label: { en: 'App password' } },
  ],
});

const props = (over: Partial<IConnectorsSectionProps> = {}): IConnectorsSectionProps => ({
  catalog: [mail, rss],
  connections: [],
  onConnect: vi.fn(async () => null),
  onCheck: vi.fn(async () => null),
  onRemove: vi.fn(async () => null),
  ...over,
});

describe('ConnectorsSection', () => {
  it('groups the catalog by kind and connects with the values of the form', async () => {
    const p = props();
    render(<ConnectorsSection {...p} />);
    expect(screen.getByText('Mail')).toBeTruthy();
    expect(screen.getByText('Feeds')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /RSS or Atom feed/ }));
    const url = screen.getByLabelText('Feed address');
    fireEvent.change(url, { target: { value: 'https://example.com/feed.xml' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Connect' })[1]);
    await waitFor(() =>
      expect(p.onConnect).toHaveBeenCalledWith({
        connector: 'rss',
        name: '',
        values: { url: 'https://example.com/feed.xml' },
      }),
    );
  });

  it('draws a choice as buttons, a secret as a password, and shows the refusal', async () => {
    const p = props({ onConnect: vi.fn(async () => 'Wrong password') });
    render(<ConnectorsSection {...p} />);
    fireEvent.click(screen.getByRole('button', { name: /Mail \(IMAP\)/ }));
    expect(document.querySelector('select')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'STARTTLS' }));
    const pw = screen.getByLabelText('App password') as HTMLInputElement;
    expect(pw.type).toBe('password');
    fireEvent.change(pw, { target: { value: 'secret' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Connect' })[0]);
    await waitFor(() => expect(screen.getByText('Wrong password')).toBeTruthy());
    expect(p.onConnect).toHaveBeenCalledWith({
      connector: 'imap',
      name: '',
      values: { security: 'starttls', password: 'secret' },
    });
  });

  it('lists a connection with its error in words, checks and disconnects it', async () => {
    const conn = readConnectorConn({
      id: 'cx1',
      connector: 'rss',
      kind: 'feed',
      name: 'Example blog',
      account: 'Example blog',
      state: 'error',
      error: 'The feed answered 500',
    });
    const p = props({ connections: [conn] });
    render(<ConnectorsSection {...p} />);
    expect(screen.getByText('Example blog')).toBeTruthy();
    expect(screen.getByText('The feed answered 500')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    await waitFor(() => expect(p.onCheck).toHaveBeenCalledWith('cx1'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Disconnect' })[0]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Disconnect' })[1]);
    await waitFor(() => expect(p.onRemove).toHaveBeenCalledWith('cx1'));
  });

  it('shows the step a connection still waits for, with its link', () => {
    const conn = readConnectorConn({
      id: 'cx2',
      connector: 'telegram-bot',
      kind: 'chat',
      name: '@my_bot',
      account: '@my_bot',
      state: 'ok',
      next: { text: { en: 'Open the link in Telegram and press Start' }, url: 'https://t.me/my_bot?start=abc' },
    });
    render(<ConnectorsSection {...props({ connections: [conn] })} />);
    expect(screen.getByText('Open the link in Telegram and press Start')).toBeTruthy();
    const link = screen.getByRole('link', { name: /Open the link/ });
    expect(link.getAttribute('href')).toBe('https://t.me/my_bot?start=abc');
  });
});
