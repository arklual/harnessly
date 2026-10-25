// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PortalContext } from '@/next/ui/portal';
import { t } from '@/next/i18n';
import ShareDialog from '@/next/features/designly/access/share-dialog';
import type { IGuestLink, IProjectAccess } from '@/next/features/designly/access/api';

const toast = vi.hoisted(() => vi.fn());
vi.mock('@/next/ui/toast', () => ({ toast }));

const written = vi.fn();

beforeEach(() => {
  written.mockReset();
  toast.mockReset();
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: written.mockResolvedValue(undefined) },
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const host = createRef<HTMLDivElement>();
const inRoot = (ui: React.ReactNode) =>
  render(
    <PortalContext.Provider value={host}>
      <div className="hx-root" ref={host} />
      {ui}
    </PortalContext.Provider>,
  );

const json = (body: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
  );

const owner: IProjectAccess = {
  role: 'owner',
  owner: 'boss@x.ru',
  ownerName: 'Boss',
  team: 'view',
  canManage: true,
  editorsCanShare: false,
  request: null,
  people: [],
  invites: [],
  requests: [],
};

const link = (over: Partial<IGuestLink> = {}): IGuestLink => ({
  id: 'g1',
  title: 'Client',
  rights: 'view',
  expiresAt: '2099-01-01T00:00:00Z',
  revokedAt: null,
  opens: 3,
  createdAt: '2026-10-20T10:00:00Z',
  url: 'https://sinopia.example/s/tok1',
  comments: 2,
  ...over,
});

const props = (access: IProjectAccess) => ({
  open: true,
  onClose: vi.fn(),
  project: 'p1',
  title: 'Landing',
  access,
  onNext: vi.fn(),
  onCopyLink: vi.fn(),
  onClaim: vi.fn().mockResolvedValue(undefined),
});

const calls = (mock: ReturnType<typeof vi.fn>) =>
  (mock.mock.calls as unknown as [string, RequestInit | undefined][]).map(([url, init]) => [
    url,
    init?.method ?? 'GET',
    init?.body ? JSON.parse(init.body as string) : undefined,
  ]);

/** A gateway with the guest links of one project; changes answer as the real one would. */
const gateway = (start: IGuestLink[]) => {
  const state = [...start];
  return vi.fn((url: string, init?: RequestInit) => {
    if (!url.includes('/shares')) return json({ people: [], log: [], ...owner });
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(init.body as string) : {};
    if (method === 'POST') {
      const made = link({
        id: 'g2',
        title: body.title,
        rights: body.rights,
        url: 'https://sinopia.example/s/tok2',
      });
      state.unshift(made);
      return json(made, 201);
    }
    if (method === 'PATCH') {
      const i = state.findIndex((l) => url.endsWith(`/${l.id}`));
      state[i] = {
        ...state[i]!,
        ...(body.rights ? { rights: body.rights } : {}),
        expiresAt: body.ttl ? '2099-06-01T00:00:00Z' : state[i]!.expiresAt,
      };
      return json(state[i]);
    }
    if (method === 'DELETE') return json({ ok: true });
    return json(state);
  });
};

const openSettings = async () => {
  fireEvent.click(await screen.findByRole('button', { name: t('next.access.linkSettings') }));
  return within(
    await screen
      .findByText(t('next.access.guest.title'))
      .then((h) => h.closest('[data-section="guest"]') as HTMLElement),
  );
};

describe('the link without sign-in', () => {
  it('lists the links with their rights and term, above the invites', async () => {
    vi.stubGlobal('fetch', gateway([link()]));
    inRoot(<ShareDialog {...props(owner)} />);
    const block = await openSettings();
    expect(block.getByText('Client')).toBeTruthy();
    expect(block.getByText(new RegExp(`^${t('next.access.can.view')} · `))).toBeTruthy();
    expect(block.getByText(t('next.access.guest.lead'))).toBeTruthy();
  });

  it('is not there for a gateway that has no such links', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => json({ error: 'nope' }, 404)),
    );
    inRoot(<ShareDialog {...props(owner)} />);
    fireEvent.click(await screen.findByRole('button', { name: t('next.access.linkSettings') }));
    await screen.findByText(t('next.access.invitesTitle'));
    expect(screen.queryByText(t('next.access.guest.title'))).toBeNull();
  });

  it('makes a link and copies it at once', async () => {
    const fetchMock = gateway([]);
    vi.stubGlobal('fetch', fetchMock);
    inRoot(<ShareDialog {...props(owner)} />);
    const block = await openSettings();
    fireEvent.change(block.getByLabelText(t('next.access.guest.name')), { target: { value: 'Agency' } });
    fireEvent.click(block.getByRole('button', { name: t('next.access.linkMake') }));
    await waitFor(() => expect(written).toHaveBeenCalledWith('https://sinopia.example/s/tok2'));
    expect(calls(fetchMock)).toContainEqual([
      expect.stringContaining('/p1/shares'),
      'POST',
      { title: 'Agency', rights: 'view', ttl: '7d' },
    ]);
    await waitFor(() => expect(toast).toHaveBeenCalledWith(t('next.access.copied')));
    expect(await block.findByText('Agency')).toBeTruthy();
  });

  it('extends a link by 7 days and changes what it allows', async () => {
    const fetchMock = gateway([link()]);
    vi.stubGlobal('fetch', fetchMock);
    inRoot(<ShareDialog {...props(owner)} />);
    const block = await openSettings();
    await block.findByText('Client');
    fireEvent.click(block.getByRole('button', { name: t('next.access.guest.actions') }));
    fireEvent.click(
      within(await screen.findByRole('menu')).getByRole('menuitem', { name: t('next.access.guest.extend') }),
    );
    await waitFor(() =>
      expect(calls(fetchMock)).toContainEqual([
        expect.stringContaining('/p1/shares/g1'),
        'PATCH',
        { ttl: '7d' },
      ]),
    );
    await waitFor(() => expect(block.queryByRole('menu')).toBeNull());
    fireEvent.click(block.getByRole('button', { name: t('next.access.guest.actions') }));
    fireEvent.click(
      within(await screen.findByRole('menu')).getByRole('menuitem', {
        name: t('next.access.guest.make.comment'),
      }),
    );
    await waitFor(() =>
      expect(calls(fetchMock)).toContainEqual([
        expect.stringContaining('/p1/shares/g1'),
        'PATCH',
        { rights: 'comment' },
      ]),
    );
    expect(await block.findByText(new RegExp(`^${t('next.access.can.comment')} · `))).toBeTruthy();
  });

  it('copies an existing link again and revokes it', async () => {
    const fetchMock = gateway([link()]);
    vi.stubGlobal('fetch', fetchMock);
    inRoot(<ShareDialog {...props(owner)} />);
    const block = await openSettings();
    await block.findByText('Client');
    fireEvent.click(block.getByRole('button', { name: t('next.access.copy') }));
    await waitFor(() => expect(written).toHaveBeenCalledWith('https://sinopia.example/s/tok1'));
    fireEvent.click(block.getByRole('button', { name: t('next.access.guest.actions') }));
    fireEvent.click(
      within(await screen.findByRole('menu')).getByRole('menuitem', { name: t('next.access.revoke') }),
    );
    await waitFor(() =>
      expect(calls(fetchMock)).toContainEqual([
        expect.stringContaining('/p1/shares/g1'),
        'DELETE',
        undefined,
      ]),
    );
    await waitFor(() => expect(block.queryByText('Client')).toBeNull());
  });

  it('says the gateway words when making a link is refused', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) =>
        url.includes('/shares')
          ? init?.method === 'POST'
            ? json({ error: 'Только владелец', code: 'forbidden' }, 403)
            : json([])
          : json(owner),
      ),
    );
    inRoot(<ShareDialog {...props(owner)} />);
    const block = await openSettings();
    fireEvent.click(block.getByRole('button', { name: t('next.access.linkMake') }));
    expect(await screen.findByText('Только владелец')).toBeTruthy();
  });
});
