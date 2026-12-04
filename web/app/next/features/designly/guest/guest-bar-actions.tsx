// Top-right view-first share viewer actions: «Войти» when signed out and «Открыть в Workspace» so anyone
// viewing a shared site, deck, or video can transition seamlessly into the workspace or sign in to comment under their
// hub identity.
import type { IGuestConfig } from '@/next/features/designly/guest/guest-config';
import Icon from '@/next/ui/icon';
import { t } from '@/next/i18n';

export const GuestBarActions = ({ config }: { config: IGuestConfig }) => {
  const signInUrl = config.me ? null : (config.signInUrl ?? null);
  const workspaceUrl = config.workspaceUrl ?? null;
  if (!signInUrl && !workspaceUrl) return null;
  return (
    <div className="hx-guest-acts">
      {signInUrl && (
        <a
          className="hx-btn hx-guest-act hx-guest-act--signin"
          data-size="sm"
          href={signInUrl}
          aria-label={t('next.guest.signIn')}
          title={t('next.guest.signIn')}
        >
          <Icon name="log-in" size="sm" />
          <span>{t('next.guest.signIn')}</span>
        </a>
      )}
      {workspaceUrl && (
        <a
          className="hx-btn hx-guest-act hx-guest-act--ws"
          data-variant="primary"
          data-size="sm"
          href={workspaceUrl}
          aria-label={t('next.guest.openWorkspace')}
          title={t('next.guest.openWorkspace')}
        >
          <Icon name="external-link" size="sm" />
          <span>{t('next.guest.openWorkspace')}</span>
        </a>
      )}
    </div>
  );
};

export default GuestBarActions;
