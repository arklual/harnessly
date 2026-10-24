import { useEffect, useState, type ReactNode } from 'react';
import { t } from '@/next/i18n';
import { useDelayed as useDelayedFlag } from '@/next/ui/skeleton';

export interface IChatStageProps {
  /** The chat's feed and composer from the chat feature; null while the chat is not there yet. */
  children: ReactNode | null;
  /** The address names a chat the list does not have, after waiting for it. */
  missing?: { onHome: () => void } | null;
  /** The pane is open beside the feed (desktop); the pane itself stands on the window's body (pane-drawer.tsx). */
  paneOpen: boolean;
  /** «В фоне» at the top right of the stage, while it is open. */
  side?: ReactNode;
  /** Another chat was picked: this one's thread fades up before it goes. */
  leaving?: boolean;
  /** The chat opens from the start page: the field comes down from where the greeting held it. */
  fromHome?: boolean;
}

/** A skeleton of a feed for the time a chat is not in memory: two exchanges, after 150 ms. */
const FeedSkeleton = () => {
  const shown = useDelayedFlag(true);
  if (!shown) return null;
  return (
    <div className="hx-chatsk" role="status" aria-label={t('next.chatStage.loading')}>
      <span className="hx-sk hx-chatsk__user" />
      <span className="hx-chatsk__agent">
        <span className="hx-sk" />
        <span className="hx-sk" />
        <span className="hx-sk" />
      </span>
      <span className="hx-sk hx-chatsk__user" />
      <span className="hx-chatsk__agent">
        <span className="hx-sk" />
        <span className="hx-sk" />
      </span>
    </div>
  );
};

/** The open chat's stage (`/c/:id`): the chat feature draws into it; the right pane sits at its side. */
/** The first moments of a chat on the stage, while its messages rise; rows a scroll mounts later do not replay it. */
const ENTER_MS = 900;

const ChatStage = ({ children, paneOpen, side, missing, leaving, fromHome }: IChatStageProps) => {
  const [entering, setEntering] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setEntering(false), ENTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div
      className="hx-stage hx-enter"
      data-enter="fade"
      data-eb="200"
      data-ed="700"
      data-phase="chat"
      data-pane={paneOpen || undefined}
      data-leaving={leaving || undefined}
      data-entering={entering || undefined}
      data-arrive={fromHome ? 'home' : undefined}
      data-side={side ? 'true' : undefined}
    >
      {missing && (
        <div className="hx-chatmiss" role="status">
          <b>{t('next.chatStage.missing')}</b>
          <span>{t('next.chatStage.missingNote')}</span>
          <button type="button" className="hx-btn" data-size="sm" onClick={missing.onHome}>
            {t('next.chatStage.toHome')}
          </button>
        </div>
      )}
      {!missing &&
        (children ?? (
          <div className="hx-feed">
            <div className="hx-feed__inner">
              <FeedSkeleton />
            </div>
          </div>
        ))}
      {side}
    </div>
  );
};

export default ChatStage;
