// «Поделиться» of a deck: who opens it (the team, everyone by link, only the person), what the team may do with it
// (look, comment, edit: an editor opens the same editor), the people invited by address with their roles, how a link
// opens, what guests may do (a link without sign-in is never more than comments), the link and «Посмотреть как гость». It sits on the project's access (the team's level, the deck's guest link) and
// changes nothing on screen until the gateway has answered. The deck's link is the first live link whose `view` carries
// a deck mode; the flags are in that `view` (deck/deck-link-view.ts). Turning the PDF on publishes the deck's PDF for
// guests first (an export with `publish`), and only then changes the link.
import { useState } from 'react';
import {
  GUEST_VERSION,
  changeGuestLink,
  createGuestLink,
  putTeam,
  revokeGuestLink,
  type TTeamLevel,
  type IGuestLink,
  type IProjectAccess,
  type TGuestRights,
} from '@/next/features/designly/access/api';
import AccessAdd from '@/next/features/designly/access/access-add';
import AccessPeople from '@/next/features/designly/access/access-people';
import { copyText } from '@/next/features/designly/access/copy-link';
import { useAction } from '@/next/features/designly/access/use-action';
import { useGuestLinks } from '@/next/features/designly/access/use-guest-links';
import { ACCESS, useProjectAccess } from '@/next/features/designly/access/use-access';
import {
  DECK_LINK_DEFAULT,
  deckViewOf,
  readDeckLinkView,
  type IDeckLinkFlags,
} from '@/next/features/designly/deck/deck-link-view';
import { deckLinkOf, liveLinks, otherLinks, revokeAll } from '@/next/features/designly/deck/share-links';
import { runDeckExport } from '@/next/features/designly/deck/exports';
import {
  DECK_AUDIENCE,
  DECK_EXPORT,
  DECK_OPENS,
  type TDeckAudience,
  type TDeckOpens,
} from '@/next/features/designly/deck/types';
import Icon from '@/next/ui/icon';
import Switch from '@/next/ui/switch';
import { Button } from '@/next/ui/button';
import { toast } from '@/next/ui/toast';
import { t } from '@/next/i18n';
import type { MachineId } from '@/next/protocol/v2';
import { useDeck } from '@/next/stores/deck';
import { useMe } from '@/next/stores/me';
import '@/next/styles/design-access.css';
import '@/next/styles/deck-share.css';

export interface IDeckShareProps {
  /** The machine the deck lives on: the PDF for guests is built there. */
  machine: MachineId;
  /** The project's id: the gateway's `project` and the deck routes' `artifact`. */
  project: string;
  title: string;
  /** The popover is leaving (its closing animation runs). */
  closing: boolean;
  /** «Посмотреть как гость»: the host turns to the link scene with the flags as they are. */
  onAsGuest: (flags: IDeckLinkFlags) => void;
}

const AUDIENCES: readonly TDeckAudience[] = [DECK_AUDIENCE.team, DECK_AUDIENCE.link, DECK_AUDIENCE.me];
const OPENS: readonly TDeckOpens[] = [DECK_OPENS.slides, DECK_OPENS.full, DECK_OPENS.video];

const AUDIENCE_KEY = {
  team: 'next.deck.share.team',
  link: 'next.deck.share.link',
  me: 'next.deck.share.me',
} as const satisfies Record<TDeckAudience, string>;
const OPENS_KEY = {
  slides: 'next.deck.share.slides',
  full: 'next.deck.share.full',
  video: 'next.deck.share.video',
} as const satisfies Record<TDeckOpens, string>;

/** What the team may do once the deck is open to it; «none» is the audience «Только я». */
const TEAM_PICK = ['view', 'comment', 'edit'] as const satisfies readonly TTeamLevel[];
type TTeamPick = (typeof TEAM_PICK)[number];
const TEAM_KEY = {
  view: 'next.deck.share.teamView',
  comment: 'next.deck.share.teamComment',
  edit: 'next.deck.share.teamEdit',
} as const satisfies Record<TTeamPick, string>;
/** The level a team gets when the deck is opened to it and it had none. */
const TEAM_DEFAULT: TTeamPick = 'comment';

const rightsOf = (comments: boolean): TGuestRights => (comments ? 'comment' : 'view');

const DeckShare = ({ machine, project, title, closing, onAsGuest }: IDeckShareProps) => {
  const deck = useDeck(project);
  const access = useProjectAccess(project);
  const guests = useGuestLinks(project);
  const action = useAction();
  const me = useMe();
  // What the toggles say while there is no link yet: they become the link's when it is made.
  const [draft, setDraft] = useState<IDeckLinkFlags & { comments: boolean }>({
    ...DECK_LINK_DEFAULT,
    comments: true,
  });
  const [now] = useState(() => Date.now());

  const links = guests.state.k === 'ready' ? guests.state.links : [];
  const live = liveLinks(links, now);
  const link = deckLinkOf(live);
  const others = otherLinks(live);
  const team = access.state.k === ACCESS.ready ? access.state.access.team : null;
  const ready = guests.state.k === 'ready' && access.state.k === ACCESS.ready && deck !== undefined;
  // The PDF is built by a headless Chrome: without one there is nothing to publish, so a new link carries no PDF.
  const canPdf = deck?.chrome === true;

  const flags: IDeckLinkFlags = (link && readDeckLinkView(link.view)) || {
    ...draft,
    pdf: draft.pdf && canPdf,
  };
  // «Видео» opens the published recording; until there is one guests get the slides, and the popover says so.
  const noVideo = flags.opens === DECK_OPENS.video && deck !== undefined && !deck.published.video;
  const comments = link ? link.rights === 'comment' : draft.comments;
  // Any live link opens the deck, so the audience is «Все по ссылке» while one is there, whatever it was made for.
  const audience: TDeckAudience =
    live.length > 0
      ? DECK_AUDIENCE.link
      : team !== null && team !== 'none'
        ? DECK_AUDIENCE.team
        : DECK_AUDIENCE.me;
  const idle = action.busy === null;

  const takeAccess = (next: IProjectAccess) => access.apply(next);
  const putLink = (next: IGuestLink) =>
    guests.put(
      links.some((l) => l.id === next.id)
        ? links.map((l) => (l.id === next.id ? next : l))
        : [next, ...links],
    );
  /** Builds the deck's PDF and keeps it as the one guests download; throws with the runtime's reason. */
  const publishPdf = async () => {
    toast(t('next.deck.menu.pdfToast'));
    await runDeckExport(machine, project, DECK_EXPORT.pdf, { publish: true, quiet: true });
  };
  const dropLinks = (ids: readonly string[]) =>
    guests.put(links.map((l) => (ids.includes(l.id) ? { ...l, revokedAt: new Date().toISOString() } : l)));

  const pickAudience = (next: TDeckAudience) => {
    if (next === audience && (next !== DECK_AUDIENCE.link || link !== null)) return;
    void action.run(`who:${next}`, async () => {
      if (next === DECK_AUDIENCE.link) {
        // The link is made now; the team keeps what it has. A PDF it offers is published before it exists.
        if (flags.pdf) await publishPdf();
        putLink(
          await createGuestLink(project, {
            title,
            rights: rightsOf(draft.comments),
            ttl: null,
            version: GUEST_VERSION.latest,
            pages: null,
            view: deckViewOf(flags),
          }),
        );
        return;
      }
      // Narrowing closes every link of the project, not only the deck's; the team level changes once all are closed.
      const outcome = await revokeAll(live, (id) => revokeGuestLink(project, id));
      dropLinks(outcome.revoked);
      if (outcome.failed.length > 0) throw new Error(t('next.deck.share.revokeFailed'));
      // The team keeps the level it has (an «edit» stays «edit»); one it had none of gets the default.
      const level = team !== null && team !== 'none' ? team : TEAM_DEFAULT;
      takeAccess(await putTeam(project, next === DECK_AUDIENCE.team ? level : 'none'));
    });
  };

  const pickTeam = (next: TTeamPick) => {
    if (next === team) return;
    void action.run(`team:${next}`, async () => takeAccess(await putTeam(project, next)));
  };

  const change = (key: string, next: Partial<IDeckLinkFlags & { comments: boolean }>) => {
    const merged = { ...flags, comments, ...next };
    if (!link) {
      setDraft(merged);
      return;
    }
    void action.run(key, async () => {
      if (merged.pdf && !flags.pdf) await publishPdf();
      putLink(
        await changeGuestLink(project, link.id, {
          rights: rightsOf(merged.comments),
          view: deckViewOf(merged),
        }),
      );
    });
  };

  /** What the project's access blocks (the add field, the people) take: the popover's one action and the fresh state. */
  const section = (current: IProjectAccess) => ({ project, access: current, action, onNext: takeAccess });

  const copy = () => {
    if (!link) return;
    copyText(Promise.resolve(link.url)).then(
      () => toast(t('next.deck.toast.linkCopied')),
      (failure: Error) => toast(t('next.site.copyFailed'), { tone: 'error', description: failure.message }),
    );
  };

  return (
    <div
      className="hx-deck-share"
      data-closing={closing ? '1' : '0'}
      data-busy={idle ? undefined : '1'}
      role="dialog"
      aria-label={t('next.deck.share.label')}
    >
      <div className="hx-deck-share__h" data-first="1">
        {t('next.deck.share.who')}
      </div>
      <div className="hx-deck-share__seg" role="radiogroup" aria-label={t('next.deck.share.who')}>
        {AUDIENCES.map((a) => (
          <button
            key={a}
            type="button"
            role="radio"
            aria-checked={audience === a}
            data-on={audience === a ? '1' : '0'}
            disabled={!ready || !idle}
            onClick={() => pickAudience(a)}
          >
            {t(AUDIENCE_KEY[a])}
          </button>
        ))}
      </div>
      {team !== null && team !== 'none' && (
        <>
          <div className="hx-deck-share__h">{t('next.deck.share.teamCan')}</div>
          <div className="hx-deck-share__seg" role="radiogroup" aria-label={t('next.deck.share.teamCan')}>
            {TEAM_PICK.map((level) => (
              <button
                key={level}
                type="button"
                role="radio"
                aria-checked={team === level}
                data-on={team === level ? '1' : '0'}
                disabled={!ready || !idle}
                onClick={() => pickTeam(level)}
              >
                {t(TEAM_KEY[level])}
              </button>
            ))}
          </div>
        </>
      )}
      {access.state.k === ACCESS.ready && (
        <div className="hx-deck-share__people">
          <div className="hx-deck-share__h">{t('next.deck.share.people')}</div>
          <AccessAdd {...section(access.state.access)} compact />
          {(access.state.access.people ?? []).length > 0 && (
            <AccessPeople {...section(access.state.access)} me={me.k === 'ready' ? me.me.email : null} />
          )}
        </div>
      )}
      <div className="hx-deck-share__h">{t('next.deck.share.how')}</div>
      <div className="hx-deck-share__seg" role="radiogroup" aria-label={t('next.deck.share.how')}>
        {OPENS.map((o) => (
          <button
            key={o}
            type="button"
            role="radio"
            aria-checked={flags.opens === o}
            data-on={flags.opens === o ? '1' : '0'}
            disabled={!ready || !idle}
            onClick={() => change('opens', { opens: o })}
          >
            {t(OPENS_KEY[o])}
          </button>
        ))}
      </div>
      {noVideo && <p className="hx-deck-share__note">{t('next.deck.share.noVideo')}</p>}
      <div className="hx-deck-share__opts">
        <div className="hx-deck-share__opt">
          <span>{t('next.deck.share.guestComments')}</span>
          <Switch
            label={t('next.deck.share.guestCommentsLabel')}
            checked={comments}
            disabled={!ready || !idle}
            onChange={(on) => change('comments', { comments: on })}
          />
        </div>
        <div className="hx-deck-share__opt">
          <span>{t('next.deck.share.pdf')}</span>
          <Switch
            label={t('next.deck.share.pdfLabel')}
            checked={flags.pdf}
            disabled={!ready || !idle || (!canPdf && !flags.pdf)}
            onChange={(on) => change('pdf', { pdf: on })}
          />
        </div>
        <div className="hx-deck-share__opt">
          <span>{t('next.deck.share.stats')}</span>
          <Switch
            label={t('next.deck.share.statsLabel')}
            checked={flags.stats}
            disabled={!ready || !idle}
            onChange={(on) => change('stats', { stats: on })}
          />
        </div>
      </div>
      {link && (
        <div className="hx-deck-share__link">
          <Icon name="link" size="sm" />
          <span>{link.url.replace(/^https?:\/\//, '')}</span>
          <Button variant="primary" size="sm" onClick={copy}>
            {t('next.deck.share.copy')}
          </Button>
        </div>
      )}
      {others.length > 0 && <p className="hx-deck-share__note">{t('next.deck.share.otherLinks')}</p>}
      {action.error && (
        <p className="hx-deck-share__error" role="alert">
          {action.error}
        </p>
      )}
      <button type="button" className="hx-deck-share__item" onClick={() => onAsGuest(flags)}>
        <Icon name="eye" />
        <span>{t('next.deck.share.asGuest')}</span>
      </button>
    </div>
  );
};

export default DeckShare;
