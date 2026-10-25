// «Ссылка без входа» of the link settings: the links that open the design for anyone, an account or not (a client, a
// guest). A name, what the link allows and its term; «Скопировать»; a small menu to extend, to change what it allows
// and to revoke. Making a link copies it at once. Every change waits for the gateway.
import { useEffect, useMemo, useState } from 'react';
import {
  changeGuestLink,
  createGuestLink,
  fetchGuestLinks,
  revokeGuestLink,
  type IGuestLink,
  type TGuestRights,
  type TTtlValue,
} from '@/next/features/designly/access/api';
import { copyText } from '@/next/features/designly/access/copy-link';
import { canLabel, untilLabel } from '@/next/features/designly/access/labels';
import RoleMenu from '@/next/features/designly/access/role-menu';
import type { ISectionProps } from '@/next/features/designly/access/section';
import TtlPicker, { STEPS } from '@/next/features/designly/access/ttl-picker';
import Icon from '@/next/ui/icon';
import Popover from '@/next/ui/popover';
import { useLeavingList } from '@/next/ui/presence';
import { toast } from '@/next/ui/toast';
import { t } from '@/next/i18n';

const OUT_MS = 200;
const RIGHTS = ['view', 'comment'] as const satisfies readonly TGuestRights[];
const EXTEND = '7d';

type TGuestLinks = { k: 'loading' } | { k: 'absent' } | { k: 'ready'; links: IGuestLink[] };

const copied = (copy: Promise<void>) =>
  copy.then(
    () => toast(t('next.access.copied')),
    (failure: Error) => toast(t('next.site.copyFailed'), { tone: 'error', description: failure.message }),
  );

const termOf = (link: IGuestLink, now: number): string => {
  if (link.expiresAt === null) return t('next.access.ttl.forever');
  if (new Date(link.expiresAt).getTime() <= now) return t('next.access.guest.ran');
  return untilLabel(link.expiresAt) ?? '';
};

interface IRowProps {
  link: IGuestLink;
  leaving: boolean;
  idle: boolean;
  now: number;
  onChange: (link: IGuestLink, change: { ttl?: TTtlValue; rights?: TGuestRights }) => void;
  onRevoke: (link: IGuestLink) => void;
}

const GuestRow = ({ link, leaving, idle, now, onChange, onRevoke }: IRowProps) => {
  const [open, setOpen] = useState(false);
  const other: TGuestRights = link.rights === 'view' ? 'comment' : 'view';
  const label = t('next.access.guest.actions');
  const pick = (run: () => void) => {
    setOpen(false);
    run();
  };
  return (
    <li className="hx-acc-row" data-leaving={leaving || undefined}>
      <span className="hx-acc-av" aria-hidden="true">
        <Icon name="link" size="sm" />
      </span>
      <span className="hx-acc-row__who">
        <span className="hx-acc-row__nm">{link.title || t('next.access.guest.untitled')}</span>
        <span className="hx-acc-row__sub">
          {[canLabel(link.rights), termOf(link, now)].filter(Boolean).join(' · ')}
        </span>
      </span>
      <button
        type="button"
        className="hx-btn"
        data-variant="ghost"
        data-size="sm"
        disabled={leaving}
        onClick={() => void copied(copyText(Promise.resolve(link.url)))}
      >
        {t('next.access.copy')}
      </button>
      <Popover
        open={open}
        onOpenChange={setOpen}
        label={label}
        side="bottom"
        align="end"
        className="hx-acc-pop"
        trigger={
          <button type="button" className="hx-head-btn" aria-label={label} disabled={leaving}>
            <Icon name="ellipsis" />
          </button>
        }
      >
        <div role="menu" aria-label={label} className="hx-acc-menu">
          <button
            type="button"
            role="menuitem"
            className="hx-acc-mi"
            disabled={!idle}
            onClick={() => pick(() => onChange(link, { ttl: EXTEND }))}
          >
            <Icon name="clock" size="sm" className="hx-acc-mi__icon" />
            <span className="hx-acc-mi__text">{t('next.access.guest.extend')}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="hx-acc-mi"
            disabled={!idle}
            onClick={() => pick(() => onChange(link, { rights: other }))}
          >
            <span className="hx-acc-mi__text">{t(`next.access.guest.make.${other}`)}</span>
          </button>
          <span className="hx-acc-mi__sep" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="hx-acc-mi"
            data-danger="true"
            disabled={!idle}
            onClick={() => pick(() => onRevoke(link))}
          >
            <span className="hx-acc-mi__text">{t('next.access.revoke')}</span>
          </button>
        </div>
      </Popover>
    </li>
  );
};

const AccessGuest = ({ project, action }: ISectionProps) => {
  const [state, setState] = useState<TGuestLinks>({ k: 'loading' });
  const [title, setTitle] = useState('');
  const [rights, setRights] = useState<TGuestRights>('view');
  const [ttl, setTtl] = useState<TTtlValue>(EXTEND);
  const [now, setNow] = useState(() => Date.now());
  const idle = action.busy === null;

  useEffect(() => {
    const abort = new AbortController();
    fetchGuestLinks(project, abort.signal).then(
      (links) => {
        setNow(Date.now());
        setState(links ? { k: 'ready', links } : { k: 'absent' });
      },
      () => undefined,
    );
    return () => abort.abort();
  }, [project]);

  const live = useMemo(
    () => (state.k === 'ready' ? state.links.filter((link) => link.revokedAt === null) : []),
    [state],
  );
  const rows = useLeavingList(live, (link: IGuestLink) => link.id, OUT_MS);
  if (state.k !== 'ready') return null;

  const put = (links: IGuestLink[]) => setState({ k: 'ready', links });

  const make = () =>
    void action.run('guest', async () => {
      // The copy starts in the press (a browser keeps the permission of the click for it) and takes the address once made.
      const made = createGuestLink(project, { title: title.trim(), rights, ttl });
      const copy = copyText(made.then((link) => link.url));
      let link: IGuestLink;
      try {
        link = await made;
      } catch (failure) {
        copy.catch(() => undefined);
        throw failure;
      }
      setNow(Date.now());
      put([link, ...state.links]);
      setTitle('');
      await copied(copy);
    });

  const change = (link: IGuestLink, patch: { ttl?: TTtlValue; rights?: TGuestRights }) =>
    void action.run(`guest:${link.id}`, async () => {
      const next = await changeGuestLink(project, link.id, patch);
      setNow(Date.now());
      put(state.links.map((l) => (l.id === next.id ? next : l)));
    });

  const revoke = (link: IGuestLink) =>
    void action.run(`guest:${link.id}`, async () => {
      await revokeGuestLink(project, link.id);
      put(state.links.map((l) => (l.id === link.id ? { ...l, revokedAt: new Date().toISOString() } : l)));
    });

  return (
    <div className="hx-acc-stack hx-acc-guest" data-section="guest">
      <h3 className="hx-acc-sec__title">{t('next.access.guest.title')}</h3>
      <p className="hx-acc-note">{t('next.access.guest.lead')}</p>
      {rows.length > 0 && (
        <ul className="hx-acc-rows">
          {rows.map(({ item, leaving }) => (
            <GuestRow
              key={item.id}
              link={item}
              leaving={leaving}
              idle={idle}
              now={now}
              onChange={change}
              onRevoke={revoke}
            />
          ))}
        </ul>
      )}
      <form
        className="hx-acc-new"
        onSubmit={(event) => {
          event.preventDefault();
          make();
        }}
      >
        <input
          className="hx-create__in hx-acc-in"
          type="text"
          aria-label={t('next.access.guest.name')}
          placeholder={t('next.access.guest.name')}
          maxLength={80}
          value={title}
          disabled={!idle}
          onChange={(event) => setTitle(event.target.value)}
        />
        <div className="hx-acc-new__opts">
          <RoleMenu
            label={t('next.access.linkRole')}
            role={rights}
            roles={RIGHTS}
            onRole={setRights}
            disabled={!idle}
          />
          <TtlPicker
            label={t('next.access.linkTerm')}
            value={ttl}
            steps={STEPS}
            withDate={false}
            disabled={!idle}
            onChange={setTtl}
          />
        </div>
        <button
          type="submit"
          className="hx-btn hx-acc-new__go"
          data-variant="primary"
          data-size="sm"
          data-busy={action.busy === 'guest'}
          disabled={!idle}
        >
          <span>{t('next.access.linkMake')}</span>
          <span className="hx-gate__spin" aria-hidden="true" />
        </button>
      </form>
    </div>
  );
};

export default AccessGuest;
