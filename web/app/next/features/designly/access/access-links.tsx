// «Настройки ссылок», a view of the share dialog: the links without sign-in (access-guest) above the invite links, and
// of these the live links (a name, the role and its term, the link's own term,
// «первые N», «Отозвать») and a form for a new one. The address of a link is only given when it is made, so «Скопировать»
// sits on that answer.
import { useEffect, useMemo, useState } from 'react';
import {
  createInvite,
  fetchAccess,
  revokeInvite,
  type IInvite,
  type IInviteMade,
  type TInviteRole,
  type TTtlValue,
} from '@/next/features/designly/access/api';
import AccessGuest from '@/next/features/designly/access/access-guest';
import { copyText, isAlive } from '@/next/features/designly/access/copy-link';
import { canLabel, INVITE_ROLES } from '@/next/features/designly/access/labels';
import RoleMenu from '@/next/features/designly/access/role-menu';
import { change, type ISectionProps } from '@/next/features/designly/access/section';
import TtlPicker, { dayLabel, ttlLabel } from '@/next/features/designly/access/ttl-picker';
import Icon from '@/next/ui/icon';
import { useLeavingList } from '@/next/ui/presence';
import { toast } from '@/next/ui/toast';
import { t } from '@/next/i18n';

const OUT_MS = 200;
const LINK_STEPS = ['1h', '1d', '7d'] as const;
const NOW_MS = 30_000;

/** «ссылка до 30.10» of a link; nothing for a date that does not read. */
const linkUntil = (iso: string): string => {
  const day = dayLabel(iso);
  return day === null ? '' : t('next.access.linkUntil', { date: day });
};

/** The clock, read again every so often: a link that ran out while the dialog stayed open leaves the list. */
const useNow = (every: number) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
};

const copy = (url: string) =>
  copyText(Promise.resolve(url)).then(
    () => toast(t('next.access.copied')),
    (failure: Error) => toast(t('next.site.copyFailed'), { tone: 'error', description: failure.message }),
  );

const AccessLinks = (props: ISectionProps) => {
  const { project, access, action } = props;
  const now = useNow(NOW_MS);
  // The list keeps its identity between renders: the leaving list compares it by reference.
  const live = useMemo(() => (access.invites ?? []).filter((i) => isAlive(i, now)), [access.invites, now]);
  const rows = useLeavingList(live, (i: IInvite) => i.id, OUT_MS);
  const [title, setTitle] = useState('');
  const [role, setRole] = useState<TInviteRole>('view');
  const [roleTtl, setRoleTtl] = useState<TTtlValue>(null);
  const [ttl, setTtl] = useState<TTtlValue>('7d');
  const [places, setPlaces] = useState('');
  const [made, setMade] = useState<IInviteMade | null>(null);
  const idle = action.busy === null;

  const make = () => {
    const count = Number.parseInt(places, 10);
    void action.run('invite', async () => {
      const link = await createInvite(project, {
        title: title.trim(),
        role,
        roleTtl,
        ttl,
        maxUses: Number.isInteger(count) && count > 0 ? count : null,
      });
      setMade(link);
      setTitle('');
      setPlaces('');
      // The list of links is the gateway's: it is read again behind the new one.
      const next = await fetchAccess(project);
      if (next) props.onNext(next);
    });
  };

  return (
    <div className="hx-acc-stack" data-section="invites">
      {access.canManage && <AccessGuest {...props} />}
      <h3 className="hx-acc-sec__title">{t('next.access.invitesTitle')}</h3>
      <p className="hx-acc-note">{t('next.access.linksLead')}</p>
      {rows.length === 0 && <p className="hx-acc-note hx-acc-note--quiet">{t('next.access.linksNone')}</p>}
      {rows.length > 0 && (
        <ul className="hx-acc-rows">
          {rows.map(({ item: invite, leaving }) => (
            <li key={invite.id} className="hx-acc-row" data-leaving={leaving || undefined}>
              <span className="hx-acc-av" aria-hidden="true">
                <Icon name="link" size="sm" />
              </span>
              <span className="hx-acc-row__who">
                <span className="hx-acc-row__nm">{invite.title || canLabel(invite.role)}</span>
                <span className="hx-acc-row__sub">
                  {[
                    [canLabel(invite.role), ttlLabel(invite.roleTtl)].filter(Boolean).join(', '),
                    linkUntil(invite.expiresAt),
                    invite.maxUses !== null ? t('next.access.firstN', { n: invite.maxUses }) : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <button
                type="button"
                className="hx-btn"
                data-variant="ghost"
                data-size="sm"
                disabled={!idle || leaving}
                onClick={() => change(props, `rv:${invite.id}`, () => revokeInvite(project, invite.id))}
              >
                {t('next.access.revoke')}
              </button>
            </li>
          ))}
        </ul>
      )}
      <h3 className="hx-acc-sec__title">{t('next.access.linkNew')}</h3>
      {made && (
        <div className="hx-acc-made">
          <input
            className="hx-create__in hx-acc-in"
            readOnly
            aria-label={t('next.access.linkMade')}
            value={made.url}
          />
          <button type="button" className="hx-btn" data-size="sm" onClick={() => void copy(made.url)}>
            {t('next.access.copy')}
          </button>
        </div>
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
          aria-label={t('next.access.linkTitle')}
          placeholder={t('next.access.linkTitle')}
          maxLength={80}
          value={title}
          disabled={!idle}
          onChange={(event) => setTitle(event.target.value)}
        />
        <div className="hx-acc-new__opts">
          <RoleMenu
            label={t('next.access.linkRole')}
            role={role}
            roles={INVITE_ROLES}
            onRole={setRole}
            term={{ value: roleTtl, onChange: setRoleTtl }}
            showTerm
            disabled={!idle}
          />
          <TtlPicker
            label={t('next.access.linkTerm')}
            prefix={t('next.access.linkLives')}
            value={ttl}
            steps={LINK_STEPS}
            withDate={false}
            withForever={false}
            disabled={!idle}
            onChange={setTtl}
          />
          <input
            className="hx-create__in hx-acc-in hx-acc-in--num"
            type="text"
            inputMode="numeric"
            aria-label={t('next.access.places')}
            placeholder={t('next.access.places')}
            value={places}
            disabled={!idle}
            onChange={(event) => setPlaces(event.target.value.replace(/\D/g, '').slice(0, 4))}
          />
        </div>
        <button
          type="submit"
          className="hx-btn hx-acc-new__go"
          data-variant="primary"
          data-size="sm"
          data-busy={action.busy === 'invite'}
          disabled={!idle}
        >
          <span>{t('next.access.linkMake')}</span>
          <span className="hx-gate__spin" aria-hidden="true" />
        </button>
      </form>
    </div>
  );
};

export default AccessLinks;
