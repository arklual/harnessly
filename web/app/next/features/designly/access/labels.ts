// The words of roles and levels, and the menus they are chosen from.
import type { IChoice } from '@/next/features/designly/access/choice-menu';
import type { TGrantRole, TInviteRole, TRole, TTeamLevel } from '@/next/features/designly/access/api';
import { t } from '@/next/i18n';

export const roleLabel = (role: TRole): string => t(`next.access.role.${role}`);

/** The roles to give: «Управлять» only where the giver manages. */
export const grantRoles = (mayManage: boolean): IChoice<TGrantRole>[] =>
  (mayManage ? (['view', 'comment', 'edit', 'manage'] as const) : (['view', 'comment', 'edit'] as const)).map(
    (value) => ({ value, label: roleLabel(value) }),
  );

export const inviteRoles = (): IChoice<TInviteRole>[] =>
  (['view', 'comment', 'edit'] as const).map((value) => ({ value, label: roleLabel(value) }));

export const teamLevels = (): IChoice<TTeamLevel>[] =>
  (['none', 'view', 'comment', 'edit'] as const).map((value) => ({
    value,
    label: value === 'none' ? t('next.access.team.none') : roleLabel(value),
  }));
