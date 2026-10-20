// The agent conversation in the centre of the page: the open workspace's active agent tab, its timeline and its
// composer. Keeps the workspace list and the layout loaded; a tab the page asked to focus is focused when it arrives.
import { useEffect } from 'react';
import TimelineView from '@/components/timeline/timeline-view';
import AgentComposer from '@/components/workspace/agent-composer';
import useWorkspaceStore from '@/hooks/use-workspace-store';
import { collectPanes, useLayoutStore } from '@/hooks/use-layout';
import useTabStore from '@/hooks/use-tab-store';
import useTimeline from '@/hooks/use-timeline';
import type { ITab } from '@/types/terminal';
import { useRouter } from '@/platform/router';
import { parseAppLocation } from '@/lib/hl-conversation-url';

const AgentConversation = ({ tab }: { tab: ITab }) => {
  const provider = tab.panelType === 'codex-cli' ? 'codex' : 'claude';
  const status = useTabStore((s) => s.tabs[tab.id]);
  const timeline = useTimeline({
    sessionName: tab.sessionName,
    agentSessionId: status?.agentSessionId ?? tab.agentState?.sessionId ?? null,
    panelType: provider === 'codex' ? 'codex-cli' : 'claude-code',
  });
  const cliState = status?.cliState ?? 'idle';
  const working = cliState === 'busy';
  return (
    <div className="agent-pane flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1">
        <TimelineView
          provider={provider}
          entries={timeline.entries}
          tasks={timeline.tasks}
          sessionId={timeline.sessionId}
          sessionName={tab.sessionName}
          tabId={tab.id}
          initMeta={timeline.initMeta}
          sessionStats={timeline.sessionStats}
          cliState={cliState}
          wsStatus={timeline.wsStatus}
          isLoading={timeline.isLoading}
          error={timeline.error}
          onRetry={timeline.retrySession}
          onLoadMore={timeline.loadMore}
          hasMore={timeline.hasMore}
          jsonlPath={timeline.jsonlPath}
          liveText={timeline.liveText}
          launchingSince={status?.launchingSince ?? null}
          compactingSince={status?.compactingSince ?? null}
          awaiting={cliState === 'needs-input'}
        />
      </div>
      <div className="mx-auto w-full max-w-content px-4 pb-4">
        <AgentComposer tabId={tab.id} provider={provider} working={working} />
      </div>
    </div>
  );
};

export default function TerminalPage() {
  useRouter();
  const selectedRef = typeof window === 'undefined' ? null : parseAppLocation(window.location.search).ref;
  const selectedTabId = selectedRef?.kind === 'agent' ? selectedRef.id : null;
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeWorkspaceId);
  const layout = useLayoutStore((s) => s.layout);
  const workspaceId = useLayoutStore((s) => s.workspaceId);

  useEffect(() => {
    if (!activeWorkspaceId) return;
    useLayoutStore.getState().setWorkspaceId(activeWorkspaceId);
    void useLayoutStore.getState().fetchLayout(activeWorkspaceId);
  }, [activeWorkspaceId]);

  if (!layout || !workspaceId) return null;
  // The conversation the page shows (its address) wins over the layout's own focus.
  const panes = collectPanes(layout.root);
  const pane = panes.find((p) => p.id === layout.activePaneId) ?? panes[0];
  const addressed = selectedTabId
    ? panes.flatMap((p) => p.tabs).find((t) => t.id === selectedTabId)
    : undefined;
  const tab = addressed ?? pane?.tabs.find((t) => t.id === pane.activeTabId) ?? pane?.tabs[0];
  if (!tab || (tab.panelType !== 'claude-code' && tab.panelType !== 'codex-cli')) return null;
  return <AgentConversation key={tab.id} tab={tab} />;
}
