// «Ссылки-приглашения»: the live links (a name, the role and its term, the link's own term, «первые N», «Отозвать») and a
// form for a new one. The address of a link is only given when it is made, so «Скопировать» sits on that answer.
import { useEffect, useMemo, useState } from 'react';
import ChoiceMenu from '@/next/features/designly/access/choice-menu';
import { inviteRoles, roleLabel } from '@/next/features/designly/access/labels';
import { change, type ISectionProps } from '@/next/features/designly/access/section';
import TtlPicker, { dayLabel, ttlLabel } from '@/next/features/designly/access/ttl-picker';
import {
  createInvite,
  fetchAccess,
  revokeInvite,
  type IInvite,
  type IInviteMade,
  type TInviteRole,
  type TTtlValue,
} from '@/next/features/designly/access/api';
import { useLeavingList } from '@/next/ui/presence';
import { toast } from '@/next/ui/toast';
import { t } from '@/next/i18n';

const OUT_MS = 200;
const LINK_STEPS = ['1h', '1d', '7d'] as const;

const alive = (invite: IInvite, now: number): boolean =>
  invite.revokedAt === null &&
  new Date(invite.expiresAt).getTime() > now &&
  (invite.maxUses === null || invite.uses < invite.maxUses);

/** «до 30.10» of a link; nothing for a date that does not read. */
const linkUntil = (iso: string): string => {
  const day = dayLabel(iso);
  return day === null ? '' : t('next.access.linkUntil', { date: day });
};

const NOW_MS = 30_000;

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
  navigator.clipboard
    ?.writeText(url)
    .then(() => toast(t('next.access.copied')))
    .catch((failure: Error) =>
      toast(t('next.site.copyFailed'), { tone: 'error', description: failure.message }),
    );

const AccessInvites = (props: ISectionProps) => {
  const { project, access, action } = props;
  const now = useNow(NOW_MS);
  // The list keeps its identity between renders: the leaving list compares it by reference.
  const live = useMemo(() => (access.invites ?? []).filter((i) => alive(i, now)), [access.invites, now]);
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
    <section className="hx-acc-sec" data-section="invites">
      <h3 className="hx-acc-sec__title">{t('next.access.invites')}</h3>
      {rows.length > 0 && (
        <ul className="hx-acc-rows">
          {rows.map(({ item: invite, leaving }) => (
            <li key={invite.id} className="hx-acc-row" data-leaving={leaving || undefined}>
              <span className="hx-acc-row__who">
                {invite.title || roleLabel(invite.role)}
                <span className="hx-acc-row__sub">
                  {[
                    [roleLabel(invite.role), ttlLabel(invite.roleTtl)].filter(Boolean).join(', '),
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
      {made && (
        <div className="hx-acc-made">
          <input
            className="hx-create__in hx-acc-in"
            readOnly
            aria-label={t('next.access.linkNew')}
            value={made.url}
          />
          <button type="button" className="hx-btn" data-size="sm" onClick={() => void copy(made.url)}>
            {t('next.access.copy')}
          </button>
        </div>
      )}
      <form
        className="hx-acc-add"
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
        <ChoiceMenu
          label={t('next.access.role')}
          value={role}
          options={inviteRoles()}
          disabled={!idle}
          onChange={setRole}
        />
        <TtlPicker
          label={t('next.access.term')}
          value={roleTtl}
          withDate={false}
          disabled={!idle}
          onChange={setRoleTtl}
        />
        <TtlPicker
          label={t('next.access.linkTerm')}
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
        <button
          type="submit"
          className="hx-btn"
          data-variant="primary"
          data-busy={action.busy === 'invite'}
          disabled={!idle}
        >
          <span>{t('next.access.linkMake')}</span>
          <span className="hx-gate__spin" aria-hidden="true" />
        </button>
      </form>
    </section>
  );
};

export default AccessInvites;
