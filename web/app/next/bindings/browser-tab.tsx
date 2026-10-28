// One browser tab of the pane: the page in a preview slot of the machine, asked for again on every address and reload.
import { useEffect, useState } from 'react';
import BrowserView from '@/next/features/pane/browser-view';
import { fetchPorts, openPreview, type IListeningPort } from '@/next/core/net/preview';
import { useLinkRestored } from '@/next/stores/connection';
import { t } from '@/next/i18n';
import type { Conversation } from '@/next/protocol/v2';
import type { TTab } from '@/next/features/pane/pane-tabs';

/** Browser tabs take these slots: ports one, sites another (the runtime keeps 1–6 for ports, 7–8 for sites). */
const PORT_SLOT = 3;
const SITE_SLOT = 7;

interface IBrowserTabProps {
  conv: Conversation;
  tab: Extract<TTab, { kind: 'browser' }>;
  onChange: (tab: Extract<TTab, { kind: 'browser' }>) => void;
  onNewTab: () => void;
}

/** One browser tab: the page in its slot, asked for again on every address and reload. */
const BrowserTab = ({ conv, tab, onChange, onNewTab }: IBrowserTabProps) => {
  const [reloadKey, setReloadKey] = useState(0);
  // A reload asked from outside the tab (the agent published the page again) is one more press of «Обновить».
  const asked = tab.reload ?? 0;
  const [heard, setHeard] = useState(asked);
  if (asked !== heard) {
    setHeard(asked);
    setReloadKey((n) => n + 1);
  }
  const [slot, setSlot] = useState<{ key: string; src: string | null; error: string | null } | null>(null);
  const [ports, setPorts] = useState<IListeningPort[] | null>(null);
  const [portsError, setPortsError] = useState<string | null>(null);
  const [portsAttempt, setPortsAttempt] = useState(0);
  const restored = useLinkRestored(conv.machineId);
  const at = tab.hist[tab.hi] ?? null;
  const key = at ? `${at.text}|${reloadKey}` : '';

  useEffect(() => {
    if (!at) return;
    let live = true;
    const slotNo = at.target.kind === 'port' ? PORT_SLOT : SITE_SLOT;
    const asked = `${at.text}|${reloadKey}`;
    const { target } = at;
    // A port nobody listens on gets words, not the browser's broken page in the frame.
    const down =
      target.kind === 'port'
        ? fetchPorts(conv.machineId, []).then(
            (list) => !list.some((p) => p.port === target.port),
            () => false,
          )
        : Promise.resolve(false);
    Promise.all([openPreview(conv.machineId, target, slotNo, at.path), down]).then(
      ([opened, isDown]) => {
        if (!live) return;
        if (isDown && target.kind === 'port')
          setSlot({ key: asked, src: null, error: t('next.pane.portDown', { port: target.port }) });
        else setSlot({ key: asked, src: opened.enterUrl, error: null });
      },
      (failure: Error) => live && setSlot({ key: asked, src: null, error: failure.message }),
    );
    return () => {
      live = false;
    };
  }, [conv.machineId, at, reloadKey]);

  const empty = at === null;
  useEffect(() => {
    if (!empty) return;
    const abort = new AbortController();
    fetchPorts(conv.machineId, [conv.cwd], abort.signal).then(
      (list) => {
        const shown = list.filter((p) => p.responding && p.kind === 'site');
        setPorts([...shown.filter((p) => p.group === 'chat'), ...shown.filter((p) => p.group !== 'chat')]);
        setPortsError(null);
      },
      (failure: Error) => {
        if (!abort.signal.aborted) setPortsError(failure.message);
      },
    );
    return () => abort.abort();
  }, [conv.machineId, conv.cwd, empty, portsAttempt, restored]);

  return (
    <BrowserView
      address={at?.text ?? ''}
      canBack={tab.hi > 0}
      canForward={tab.hi < tab.hist.length - 1}
      src={slot?.key === key ? slot.src : null}
      error={slot?.key === key ? slot.error : null}
      ports={ports}
      portsError={ports === null ? portsError : null}
      onRetryPorts={() => {
        setPortsError(null);
        setPortsAttempt((n) => n + 1);
      }}
      reloadKey={reloadKey}
      onGo={(next) => onChange({ ...tab, hist: [...tab.hist.slice(0, tab.hi + 1), next], hi: tab.hi + 1 })}
      onHistory={(step) =>
        onChange({ ...tab, hi: Math.max(0, Math.min(tab.hist.length - 1, tab.hi + step)) })
      }
      onReload={() => setReloadKey((n) => n + 1)}
      onNewTab={onNewTab}
    />
  );
};

export default BrowserTab;
