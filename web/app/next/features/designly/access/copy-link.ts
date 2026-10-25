// «Копировать ссылку» of the share dialog: an invitation that gives what the team has (or «смотреть» where only the
// invited open the design) for the longest a link lives. The gateway shows a link's address only when it makes it, so
// the dialog keeps the one it made for a project and copies it again while it is alive and gives the same role;
// otherwise it makes a new one.
import {
  createInvite,
  fetchAccess,
  type IInvite,
  type IProjectAccess,
  type TInviteRole,
  type TTeamLevel,
} from '@/next/features/designly/access/api';
import { t } from '@/next/i18n';

/** A link lives at most 7 days at the gateway. */
export const SHARE_LINK_TTL = '7d' as const;

interface IMadeLink {
  id: string;
  url: string;
  role: TInviteRole;
}

const made = new Map<string, IMadeLink>();

/** The role a copied link gives: the team's, or «смотреть» where only the invited open the design. */
export const linkRole = (team: TTeamLevel): TInviteRole => (team === 'none' ? 'view' : team);

/** Not revoked, not run out, places left. */
export const isAlive = (invite: IInvite, now: number): boolean =>
  invite.revokedAt === null &&
  new Date(invite.expiresAt).getTime() > now &&
  (invite.maxUses === null || invite.uses < invite.maxUses);

export interface IShareLink {
  url: string;
  role: TInviteRole;
  /** The project's state with the new link in it; null when the kept link was copied. */
  next: IProjectAccess | null;
}

export const shareLink = async (project: string, access: IProjectAccess): Promise<IShareLink> => {
  const role = linkRole(access.team);
  const kept = made.get(project);
  const now = Date.now();
  if (kept && kept.role === role && (access.invites ?? []).some((i) => i.id === kept.id && isAlive(i, now)))
    return { url: kept.url, role, next: null };
  const link = await createInvite(project, {
    title: t('next.access.commonLink'),
    role,
    roleTtl: null,
    ttl: SHARE_LINK_TTL,
    maxUses: null,
  });
  made.set(project, { id: link.id, url: link.url, role });
  return { url: link.url, role, next: await fetchAccess(project) };
};

/** Only the tests forget the links made. */
export const forgetShareLinks = () => made.clear();

/**
 * Puts the text on the clipboard. Safari keeps the click's permission only for a write started in the click, so where
 * the browser takes a pending item the write starts at once and the text arrives when it is known.
 */
export const copyText = async (text: Promise<string>): Promise<void> => {
  const clip = navigator.clipboard;
  if (!clip) throw new Error(t('next.site.copyFailed'));
  if (typeof ClipboardItem !== 'undefined' && typeof clip.write === 'function') {
    const blob = text.then((value) => new Blob([value], { type: 'text/plain' }));
    await clip.write([new ClipboardItem({ 'text/plain': blob })]);
    return;
  }
  await clip.writeText(await text);
};
