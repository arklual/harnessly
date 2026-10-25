// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PortalContext } from '@/next/ui/portal';
import { t } from '@/next/i18n';
import AccessLog from '@/next/features/designly/access/access-log';
import InviteAccept from '@/next/features/designly/access/invite-accept';
import NoAccess from '@/next/features/designly/access/no-access';
import ShareDialog from '@/next/features/designly/access/share-dialog';
import TtlPicker from '@/next/features/designly/access/ttl-picker';
import { fetchAccess, type IProjectAccess } from '@/next/features/designly/access/api';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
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

const manager: IProjectAccess = {
  role: 'owner',
  owner: 'boss@x.ru',
  ownerName: 'Boss',
  team: 'view',
  canManage: true,
  editorsCanShare: false,
  request: null,
  people: [
    {
      email: 'ann@x.ru',
      role: 'edit',
      grantedBy: 'boss@x.ru',
      grantedAt: '2026-10-20T10:00:00Z',
      expiresAt: null,
      viaInvite: null,
    },
  ],
  invites: [
    {
      id: 'i1',
      title: 'Agency',
      role: 'view',
      roleTtl: '7d',
      expiresAt: '2099-01-01T00:00:00Z',
      maxUses: 5,
      uses: 1,
      revokedAt: null,
    },
  ],
  requests: [
    {
      id: 'r1',
      email: 'bob@x.ru',
      level: 'edit',
      message: 'need it',
      status: 'open',
      createdAt: '2026-10-24T10:00:00Z',
    },
  ],
};

const shareProps = (
  access: IProjectAccess,
  over: Partial<React.ComponentProps<typeof ShareDialog>> = {},
) => ({
  open: true,
  onClose: vi.fn(),
  project: 'p1',
  title: 'Landing',
  access,
  onNext: vi.fn(),
  onCopyLink: vi.fn(),
  onClaim: vi.fn().mockResolvedValue(undefined),
  ...over,
});

describe('the share dialog', () => {
  it('manager sees people, team, invites, requests', async () => {
    inRoot(<ShareDialog {...shareProps(manager)} />);
    expect(await screen.findByText(t('next.access.people'))).toBeTruthy();
    expect(screen.getByText('ann@x.ru')).toBeTruthy();
    expect(screen.getByText(t('next.access.teamTitle'))).toBeTruthy();
    expect(screen.getByRole('radio', { name: t('next.access.role.view') }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(screen.getByText(t('next.access.invites'))).toBeTruthy();
    expect(screen.getByText('Agency')).toBeTruthy();
    expect(screen.getByText(t('next.access.requests'))).toBeTruthy();
    expect(screen.getByText('bob@x.ru')).toBeTruthy();
    expect(screen.getByText(t('next.access.log'))).toBeTruthy();
    expect(screen.getByText(t('next.access.danger'))).toBeTruthy();
  });

  it('viewer sees only own role and request button', async () => {
    const viewer: IProjectAccess = {
      ...manager,
      role: 'view',
      canManage: false,
      people: undefined,
      invites: undefined,
      requests: undefined,
    };
    inRoot(<ShareDialog {...shareProps(viewer)} />);
    expect(
      await screen.findByText(t('next.access.yourRole', { role: t('next.access.role.view') })),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: t('next.access.ask') })).toBeTruthy();
    expect(screen.queryByText(t('next.access.people'))).toBeNull();
    expect(screen.queryByText(t('next.access.invites'))).toBeNull();
  });

  it('grant waits for the server before showing', async () => {
    let answer: (v: Response) => void = () => undefined;
    // Only the grant is held back; the person field's suggestions answer at once.
    const fetchMock = vi.fn((url: string) =>
      url.includes('/design/access/') ? new Promise<Response>((resolve) => (answer = resolve)) : json([]),
    );
    vi.stubGlobal('fetch', fetchMock);
    const onNext = vi.fn();
    inRoot(<ShareDialog {...shareProps(manager, { onNext })} />);
    fireEvent.change(await screen.findByLabelText(t('next.access.addPerson')), {
      target: { value: 'new@x.ru' },
    });
    fireEvent.click(screen.getByRole('button', { name: t('next.access.add') }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(call[0]).toContain('/api/ticksly/design/access/p1/people/new%40x.ru');
    expect(JSON.parse(call[1].body as string)).toEqual({ role: 'view', ttl: null });
    // Nothing is shown and nothing is taken for done until the gateway has answered.
    expect(onNext).not.toHaveBeenCalled();
    expect(screen.queryByText('new@x.ru', { selector: 'span' })).toBeNull();
    const next = {
      ...manager,
      people: [
        ...(manager.people ?? []),
        { ...manager.people![0]!, email: 'new@x.ru', role: 'view' as const },
      ],
    };
    await act(async () => answer(await json(next)));
    await waitFor(() => expect(onNext).toHaveBeenCalledWith(next));
  });

  it('says the gateway words when a change is refused', async () => {
    vi.stubGlobal('fetch', () => json({ error: 'Только владелец', code: 'forbidden' }, 403));
    inRoot(<ShareDialog {...shareProps(manager)} />);
    fireEvent.click(await screen.findByRole('button', { name: t('next.access.remove') }));
    expect(await screen.findByText('Только владелец')).toBeTruthy();
  });
});

describe('the term picker', () => {
  it('ttl picker offers 1h 1d 7d 30d date forever', async () => {
    const onChange = vi.fn();
    inRoot(<TtlPicker label="Term" value="7d" onChange={onChange} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Term' }));
    const menu = await screen.findByRole('menu');
    const names = [...menu.querySelectorAll('[role^="menuitem"]')].map((x) => x.textContent);
    expect(names).toEqual([
      t('next.access.ttl.hour'),
      t('next.access.ttl.day'),
      t('next.access.ttl.week'),
      t('next.access.ttl.month'),
      t('next.access.ttl.date'),
      t('next.access.ttl.forever'),
    ]);
    fireEvent.click(within(menu).getByText(t('next.access.ttl.forever')));
    expect(onChange).toHaveBeenCalledWith(null);
  });
});

describe('no access', () => {
  it('no access card sends a request and shows sent', async () => {
    const stranger: IProjectAccess = {
      role: null,
      owner: null,
      ownerName: 'Boss',
      team: 'none',
      canManage: false,
      editorsCanShare: false,
      request: null,
    };
    const sent = {
      ...stranger,
      request: {
        id: 'r',
        email: 'me@x.ru',
        level: 'edit' as const,
        message: 'hi',
        status: 'open' as const,
        createdAt: '2026-10-25T10:00:00Z',
      },
    };
    const fetchMock = vi.fn(() => json(sent));
    vi.stubGlobal('fetch', fetchMock);
    const onAsked = vi.fn();
    const view = render(<NoAccess project="p1" access={stranger} onAsked={onAsked} onBack={vi.fn()} />);
    expect(screen.getByText(t('next.access.owner', { name: 'Boss' }))).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: t('next.access.level.edit') }));
    fireEvent.change(screen.getByLabelText(t('next.access.message')), { target: { value: 'hi' } });
    fireEvent.click(screen.getByRole('button', { name: t('next.access.ask') }));
    await waitFor(() => expect(onAsked).toHaveBeenCalledWith(sent));
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(call[1].body as string)).toEqual({ level: 'edit', message: 'hi' });
    view.rerender(<NoAccess project="p1" access={sent} onAsked={onAsked} onBack={vi.fn()} />);
    expect(screen.getByText(t('next.access.requestSent'))).toBeTruthy();
  });
});

describe('an invite link', () => {
  it('invite accept opens the project', async () => {
    const fetchMock = vi.fn(() => json({ project: 'p1', role: 'view', until: null }));
    vi.stubGlobal('fetch', fetchMock);
    const onOpen = vi.fn();
    render(<InviteAccept token="tok_12345678" onOpen={onOpen} />);
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith('p1'));
    expect((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[0]).toContain(
      '/api/ticksly/design/access/invites/tok_12345678/accept',
    );
  });

  it('says a spent link is gone', async () => {
    vi.stubGlobal('fetch', () => json({ error: 'Ссылка истекла', code: 'gone' }, 410));
    render(<InviteAccept token="tok_12345678" onOpen={vi.fn()} />);
    expect(await screen.findByText(t('next.access.inviteGoneTitle'))).toBeTruthy();
  });
});

describe('waiting', () => {
  it('loading is a skeleton after 150 ms, not empty', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', () => new Promise(() => undefined));
    const { container } = render(<AccessLog project="p1" />);
    fireEvent.click(screen.getByRole('button', { name: t('next.access.log') }));
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(container.querySelector('.hx-sk')).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(60));
    expect(container.querySelector('.hx-sk')).not.toBeNull();
    // Not read yet is not the same as nothing in it.
    expect(screen.queryByText(t('next.access.log.empty'))).toBeNull();
  });
});

describe('without a gateway', () => {
  it('reads as no access state, quietly', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('<html>', { status: 404 })));
    expect(await fetchAccess('p1')).toBeNull();
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
    expect(await fetchAccess('p1')).toBeNull();
  });
});

beforeEach(() => {
  vi.restoreAllMocks();
  // The wide window: the menus are popovers, not the phone's sheets.
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
});
