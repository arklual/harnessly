// The Apps screen on the machine's feed: asked when the screen opens and every minute while the page is on screen, the
// last good answer kept through a stumble. The picked rows are the page's; «To chat» puts them into the start page's
// field as mentions and opens it.
import { useCallback, useEffect, useRef, useState } from 'react';
import { pageText } from '@/next/bindings/outcome';
import { loadApps } from '@/next/features/apps/api';
import AppsView from '@/next/features/apps/apps-view';
import { APP_TABS, mentionOf } from '@/next/features/apps/model';
import { t } from '@/next/i18n';
import type { AppId, AppRow, AppsFeed, MachineId } from '@/next/protocol/v2';
import { goTo, HOME, ROUTE } from '@/next/routes/routes';
import { hasFeature } from '@/next/stores/machines';
import { NEW_CHAT } from '@/next/stores/drafts';
import { setMentions } from '@/next/stores/mentions';

/** How often the feed is asked again while the screen is open. */
export const APPS_POLL_MS = 60_000;
/** A failed ask is told to the person after this many in a row (the first load tells it at once). */
const FAILS_BEFORE_TOLD = 2;
/** The «2 hours ago» of the rows move on with this clock. */
const CLOCK_MS = 60_000;

interface IAppsScreenProps {
  machine: MachineId;
  onOpenDrawer: () => void;
}

const AppsScreen = ({ machine, onOpenDrawer }: IAppsScreenProps) => {
  const supported = hasFeature(machine, 'apps');
  const [feed, setFeed] = useState<AppsFeed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [tab, setTab] = useState<AppId>(APP_TABS[0].id);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [now, setNow] = useState(() => Date.now());
  const loaded = useRef(false);

  useEffect(() => {
    if (!supported) return;
    let live = true;
    let fails = 0;
    let timer: number | undefined;
    const schedule = () => {
      timer = window.setTimeout(() => void ask(), APPS_POLL_MS);
    };
    const ask = async () => {
      window.clearTimeout(timer);
      if (document.hidden) {
        schedule();
        return;
      }
      const res = await loadApps(machine);
      if (!live) return;
      if ('ok' in res) {
        fails = 0;
        loaded.current = true;
        setFeed(res.value);
        setError(null);
        setNow(Date.now());
      } else {
        fails += 1;
        if (!loaded.current || fails >= FAILS_BEFORE_TOLD) setError(pageText(res));
      }
      schedule();
    };
    const resume = () => {
      if (!document.hidden) void ask();
    };
    void ask();
    document.addEventListener('visibilitychange', resume);
    return () => {
      live = false;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [machine, supported, attempt]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => clearInterval(timer);
  }, []);

  const toggle = useCallback(
    (key: string) =>
      setPicked((current) => {
        const next = new Set(current);
        if (!next.delete(key)) next.add(key);
        return next;
      }),
    [],
  );

  const pickTab = (id: AppId) => {
    setTab(id);
    setPicked(new Set());
  };

  const toChat = (rows: AppRow[]) => {
    setMentions(
      NEW_CHAT,
      rows.map((row) => mentionOf(tab, row)),
    );
    goTo(HOME);
  };

  return (
    <AppsView
      feed={feed}
      error={supported ? error : t('next.apps.unsupported')}
      tab={tab}
      onTab={pickTab}
      picked={picked}
      onToggle={toggle}
      onClear={() => setPicked(new Set())}
      onChat={toChat}
      onRetry={() => {
        setError(null);
        setAttempt((n) => n + 1);
      }}
      onOpenDrawer={onOpenDrawer}
      onSettings={() => goTo({ kind: ROUTE.settings, section: 'apps' })}
      now={now}
    />
  );
};

export default AppsScreen;
