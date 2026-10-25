// «Поделиться» of Sinopia Design. A person who manages sees the people with their roles and terms, the team's level, the
// links-invitations, the requests, the journal and the dangerous things; one who may only look sees their own role and
// a way to ask for more. Every change waits for the gateway and shows what it answered.
import { useEffect, useRef } from 'react';
import AccessDanger from '@/next/features/designly/access/access-danger';
import AccessInvites from '@/next/features/designly/access/access-invites';
import AccessLog from '@/next/features/designly/access/access-log';
import AccessPeople from '@/next/features/designly/access/access-people';
import AccessRequests from '@/next/features/designly/access/access-requests';
import { atLeast, isUnowned, putTeam, type IProjectAccess } from '@/next/features/designly/access/api';
import { roleLabel, teamLevels } from '@/next/features/designly/access/labels';
import RequestForm from '@/next/features/designly/access/request-form';
import { change } from '@/next/features/designly/access/section';
import { useAction } from '@/next/features/designly/access/use-action';
import Modal from '@/next/features/shell/modal';
import Segmented from '@/next/ui/segmented';
import type { TAccessFocus } from '@/next/routes/routes';
import { t } from '@/next/i18n';
import '@/next/styles/design-access.css';

export interface IShareDialogProps {
  open: boolean;
  onClose: () => void;
  project: string;
  /** The design's name, under the title. */
  title: string;
  access: IProjectAccess;
  /** `?access=` of the address: the block to bring into view. */
  focus?: TAccessFocus | null;
  onNext: (next: IProjectAccess) => void;
  /** The address of the design, for a person who may not share it further. */
  onCopyLink: () => void;
  /** The runtime takes the project for the person; resolves when the gateway knows the owner. */
  onClaim: () => Promise<void>;
}

const ShareDialog = ({
  open,
  onClose,
  project,
  title,
  access,
  focus = null,
  onNext,
  onCopyLink,
  onClaim,
}: IShareDialogProps) => {
  const action = useAction();
  const body = useRef<HTMLDivElement>(null);
  const idle = action.busy === null;
  const section = { project, access, action, onNext };

  // A push says which block it is about: the dialog opens with that one in view.
  useEffect(() => {
    if (!open || !focus) return;
    const timer = setTimeout(() => {
      body.current?.querySelector(`[data-section="${focus}"]`)?.scrollIntoView?.({ block: 'nearest' });
    }, 50);
    return () => clearTimeout(timer);
  }, [open, focus, access.canManage]);

  return (
    <Modal open={open} onClose={onClose} title={t('next.access.title')} lead={title} boxClass="hx-acc">
      <div className="hx-modal__body hx-acc-body" ref={body}>
        {access.canManage ? (
          <>
            <AccessPeople {...section} />
            <section className="hx-acc-sec" data-section="team">
              <h3 className="hx-acc-sec__title">{t('next.access.teamTitle')}</h3>
              <Segmented
                label={t('next.access.teamTitle')}
                value={access.team}
                options={teamLevels()}
                disabled={!idle}
                onChange={(level) => change(section, 'team', () => putTeam(project, level))}
              />
            </section>
            <AccessInvites {...section} />
            <AccessRequests {...section} />
            <AccessLog project={project} />
            {access.role === 'owner' && <AccessDanger {...section} />}
          </>
        ) : (
          <section className="hx-acc-sec" data-section="own">
            {access.role && (
              <p className="hx-acc-note">{t('next.access.yourRole', { role: roleLabel(access.role) })}</p>
            )}
            {(access.role === 'view' || access.role === 'comment') && (
              <RequestForm project={project} role={access.role} request={access.request} onAsked={onNext} />
            )}
            <div className="hx-acc-line">
              <button type="button" className="hx-btn" data-variant="ghost" onClick={onCopyLink}>
                {t('next.access.copyLink')}
              </button>
              {isUnowned(access) && atLeast(access.role, 'edit') && (
                <button
                  type="button"
                  className="hx-btn"
                  data-busy={action.busy === 'claim'}
                  disabled={!idle}
                  onClick={() => void action.run('claim', onClaim)}
                >
                  <span>{t('next.access.claim')}</span>
                  <span className="hx-gate__spin" aria-hidden="true" />
                </button>
              )}
            </div>
          </section>
        )}
        {action.error && (
          <p className="hx-create__err" role="alert">
            {action.error}
          </p>
        )}
      </div>
    </Modal>
  );
};

export default ShareDialog;
