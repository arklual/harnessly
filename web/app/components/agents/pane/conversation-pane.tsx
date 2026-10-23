import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Maximize2, Minimize2, PanelRightClose, Plus, X } from 'lucide-react';
import { cx } from '@/components/agents/ui';

import FileViewer from '@/components/agents/inspector/file-viewer';

import { PANE_KINDS } from '@/components/agents/pane/pane-registry';

import usePaneArrivals from '@/hooks/use-pane-arrivals';
import { ARRIVAL_REVEAL_MAX_MS, ARRIVAL_SETTLE_MS, hasArrivals } from '@/lib/hl-pane-arrival';

import { PaneSurfaceShownContext } from '@/hooks/use-pane-surface-shown';
import { OVERVIEW_TAB_ID, activateTab, closeTab, stepTab, type IPaneTab } from '@/lib/hl-pane-tabs';

import type { ITab } from '@/types/terminal';
import { t } from '@/lib/i18n';

import { KEEP_ALIVE, TabTitle, usePaneContents } from '@/components/agents/pane/use-pane-contents';

interface IConversationPaneProps {
  mode: 'agent' | 'chat';
  tab: ITab | null;
  chatId: string | null;
  provider: string;
  maximised: boolean;
  onToggleMaximised: () => void;
  onHide: () => void;
  /**
   * The agent conversation is being created and has no tab yet: the panel shows the islands a fresh
   * conversation starts with, so it does not flash an empty overview for the second before the tab arrives.
   */
  launching?: boolean;
}

/**
 * The right panel of a conversation as in Codex desktop: a row of tabs with «+», «expand» and «hide»,
 * the new tab with the address field and the tools, and each former island as a tab of its own. The first tab is the
 * overview with the islands themselves; it stays mounted, so their counts keep up behind any other tab.
 */
const ConversationPane = ({
  mode,
  tab,
  chatId,
  provider,
  maximised,
  onToggleMaximised,
  onHide,
  launching = false,
}: IConversationPaneProps) => {
  const contents = usePaneContents({ mode, tab, chatId, provider, launching });
  const { paneKey, pane, update, data, open, close, content, viewing, setViewing, openFileTab } =
    contents;
  const { cwd, files } = data;
  const idBase = useId();
  // A panel mounted for a tab the agent brought shows its skeleton while it slides in: mounting a viewer in
  // the frames of the movement stalled it for a tenth of a second.
  const [arriving] = useState(() => paneKey !== null && hasArrivals(paneKey));
  const [contentsReady, setContentsReady] = useState(!arriving);
  useEffect(() => {
    if (contentsReady) return;
    const timer = window.setTimeout(() => setContentsReady(true), ARRIVAL_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [contentsReady]);
  const paneRef = useRef<HTMLElement>(null);
  // Once mounted, the contents stay under the skeleton until they have something to show (a viewer fetches its file, a
  // document its page), then the skeleton dissolves into them: the panel is never an empty dark box in between.
  const [skeletonDone, setSkeletonDone] = useState(!arriving);
  useEffect(() => {
    const panel = paneRef.current?.querySelector<HTMLElement>('.tw-rpane-panel:not([hidden])');
    if (!contentsReady || skeletonDone || !panel) return;
    const skeleton = panel.querySelector<HTMLElement>(':scope > .tw-rpane-arrival-skeleton');
    let done = false;
    const reveal = () => {
      if (done) return;
      done = true;
      observer.disconnect();
      window.clearTimeout(timer);
      const fade = skeleton?.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 260,
        easing: 'ease-out',
        fill: 'forwards',
      });
      for (const child of panel.children) {
        if (child !== skeleton)
          child.animate(
            [
              { opacity: 0, transform: 'translateY(8px)' },
              { opacity: 1, transform: 'none' },
            ],
            { duration: 420, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
          );
      }
      if (fade) fade.onfinish = () => setSkeletonDone(true);
      else setSkeletonDone(true);
    };
    const filled = () =>
      [...panel.children].some(
        (child) =>
          child !== skeleton &&
          ((child.textContent ?? '').trim().length > 24 ||
            child.querySelector('img, svg, canvas, iframe, video, table, pre') !== null),
      );
    const observer = new MutationObserver(() => {
      if (filled()) reveal();
    });
    observer.observe(panel, { childList: true, subtree: true, characterData: true });
    const timer = window.setTimeout(reveal, ARRIVAL_REVEAL_MAX_MS);
    if (filled()) reveal();
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [contentsReady, skeletonDone]);

  const tabIdOf = (paneTab: IPaneTab) => `${idBase}-tab-${paneTab.id}`;
  const panelIdOf = (paneTab: IPaneTab) => `${idBase}-panel-${paneTab.id}`;
  const focusTab = (id: string) =>
    window.requestAnimationFrame(() => document.getElementById(`${idBase}-tab-${id}`)?.focus());
  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>, paneTab: IPaneTab) => {
    const { tabs } = pane;
    let next: string | null = null;
    if (event.key === 'ArrowRight') next = stepTab(pane, 1).activeId;
    else if (event.key === 'ArrowLeft') next = stepTab(pane, -1).activeId;
    else if (event.key === 'Home') next = tabs[0].id;
    else if (event.key === 'End') next = tabs[tabs.length - 1].id;
    else if (event.key === 'Delete') {
      if (paneTab.id === OVERVIEW_TAB_ID) return;
      event.preventDefault();
      const after = closeTab(pane, paneTab.id);
      close(paneTab);
      focusTab(after.activeId);
      return;
    } else return;
    event.preventDefault();
    update((state) => activateTab(state, next));
    focusTab(next);
  };

  useEffect(() => {
    document
      .getElementById(`${idBase}-tab-${pane.activeId}`)
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [idBase, pane.activeId]);

  const stripRef = useRef<HTMLDivElement>(null);
  usePaneArrivals(paneKey, pane.tabs, pane.activeId, stripRef, idBase);

  return (
    <section
      ref={paneRef}
      className="tw-rpane"
      data-testid="right-pane"
      data-maximised={maximised || undefined}
      aria-label={t('pane.conversationPane.panel')}
    >
      <header className="tw-rpane-strip">
        <span className="tw-rpane-edge" aria-hidden />
        <div
          ref={stripRef}
          className="tw-rpane-tabs"
          role="tablist"
          aria-label={t('pane.conversationPane.tabs')}
        >
          {pane.tabs.map((paneTab) => {
            const { icon: Icon } = PANE_KINDS[paneTab.kind];
            const selected = paneTab.id === pane.activeId;
            const pinned = paneTab.id === OVERVIEW_TAB_ID;
            return (
              <div
                key={paneTab.id}
                className="tw-rpane-tab"
                data-tab-id={paneTab.id}
                data-active={selected || undefined}
                data-pinned={pinned || undefined}
                data-unread={paneTab.unread || undefined}
                role="presentation"
              >
                <span className="tw-rpane-tab-glow" aria-hidden />
                <span className="tw-rpane-tab-light" aria-hidden />
                <button
                  type="button"
                  role="tab"
                  id={tabIdOf(paneTab)}
                  aria-selected={selected}
                  aria-controls={panelIdOf(paneTab)}
                  tabIndex={selected ? 0 : -1}
                  className="tw-rpane-tab-button"
                  onClick={() => update((state) => activateTab(state, paneTab.id))}
                  onKeyDown={(event) => onTabKey(event, paneTab)}
                >
                  <Icon />
                  <span className="tw-rpane-tab-title">
                    <TabTitle paneTab={paneTab} tab={tab} cwd={cwd} />
                  </span>
                  {paneTab.unread && (
                    <span
                      className="tw-rpane-tab-unread"
                      role="img"
                      aria-label={t('pane.conversationPane.unread')}
                    />
                  )}
                </button>
                {!pinned && (
                  <button
                    type="button"
                    className="tw-rpane-tab-close"
                    tabIndex={-1}
                    aria-label={t('pane.conversationPane.closeTab')}
                    title={t('pane.conversationPane.closeTabHint')}
                    onClick={() => close(paneTab)}
                  >
                    <X />
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <button
          type="button"
          className="tw-icon-button tw-rpane-new"
          aria-label={t('pane.conversationPane.newTab')}
          title={t('pane.conversationPane.newTab')}
          onClick={() => open('tools')}
        >
          <Plus />
        </button>
        <span className="tw-rpane-strip-actions">
          <button
            type="button"
            className="tw-icon-button tw-rpane-maximise"
            aria-label={maximised ? t('pane.conversationPane.restore') : t('pane.conversationPane.maximise')}
            aria-pressed={maximised}
            title={maximised ? t('pane.conversationPane.restoreHint') : t('pane.conversationPane.maximise')}
            onClick={onToggleMaximised}
          >
            {maximised ? <Minimize2 /> : <Maximize2 />}
          </button>
          <button
            type="button"
            className="tw-icon-button"
            data-testid="right-pane-hide"
            aria-label={t('pane.conversationPane.hide')}
            title={t('pane.conversationPane.hideHint')}
            onClick={onHide}
          >
            <PanelRightClose />
          </button>
        </span>
      </header>
      {pane.tabs.map((paneTab) => (
        <div
          key={paneTab.id}
          role="tabpanel"
          id={panelIdOf(paneTab)}
          aria-labelledby={tabIdOf(paneTab)}
          className={cx('tw-rpane-panel', `tw-rpane-panel-${paneTab.kind}`)}
          data-arriving={(paneTab.id === pane.activeId && !skeletonDone) || undefined}
          hidden={paneTab.id !== pane.activeId}
        >
          {(paneTab.id === pane.activeId || KEEP_ALIVE.has(paneTab.kind)) && contentsReady && (
            <PaneSurfaceShownContext.Provider value={paneTab.id === pane.activeId}>
              {content(paneTab)}
            </PaneSurfaceShownContext.Provider>
          )}
          {paneTab.id === pane.activeId && !skeletonDone && (
            <div className="tw-rpane-arrival-skeleton" data-over={contentsReady || undefined} aria-hidden>
              <span className="tw-skeleton" />
              <span className="tw-skeleton" />
              <span className="tw-skeleton" />
              <span className="tw-skeleton" />
            </div>
          )}
        </div>
      ))}
      <FileViewer
        file={viewing}
        files={files}
        onNavigate={setViewing}
        onClose={() => setViewing(null)}
        onOpenInPane={openFileTab}
      />
    </section>
  );
};

export default ConversationPane;
