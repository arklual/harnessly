// The right pane of the start page, where no chat is open (the chat's own is bindings/right-pane.tsx). It has the
// tools that need no chat: «Ревью» — a project of the deployment's GitLab, then a merge request, a branch or a commit —
// and the changes opened from it; a pasted link of a merge request or a commit opens too. The tools that live in a
// chat (its browser, files, terminal, plan) are named under a note that they open in a chat. «Спросить агента» on a
// change starts a new chat about it. Its state is kept as a chat's pane is (stores/home-pane-state.ts).
import { Suspense, lazy, useEffect, useEffectEvent, useState } from 'react';
import PaneDrawer from '@/next/features/shell/pane-drawer';
import ToolPane, { TOOLS_TAB } from '@/next/features/pane/tool-pane';
import ToolsLauncher, { type ITool, type IToolGroup } from '@/next/features/pane/tools-launcher';
import { Button } from '@/next/ui/button';
import Icon from '@/next/ui/icon';
import { Skeleton } from '@/next/ui/skeleton';
import { toast } from '@/next/ui/toast';
import { t } from '@/next/i18n';
import { KEY_SCOPE } from '@/next/features/keys/commands';
import { useKeys } from '@/next/features/keys/use-keys';
import { setPaneOpen } from '@/next/bindings/pane-open';
import { createConversation } from '@/next/commands';
import { failureText } from '@/next/bindings/outcome';
import { launchModel } from '@/next/features/composer/agents';
import { useStartChoice } from '@/next/bindings/use-start-choice';
import { useDefaultCwd } from '@/next/stores/projects';
import { startFolder } from '@/next/bindings/home-composer';
import { goTo, ROUTE } from '@/next/routes/routes';
import {
  HOME_TAB,
  updateHomePane,
  useHomePaneState,
  type IHomePane,
  type THomeTab,
} from '@/next/stores/home-pane-state';
import {
  askMessage,
  askRef,
  changeLinkOf,
  changeTitle,
  type IReviewContext,
} from '@/next/features/review/gitlab-pick';
import type { IPicked } from '@/next/features/review/review-picker';
import type { Conversation, ConvId, MachineId } from '@/next/protocol/v2';
import '@/next/styles/review-picker.css';

const ReviewPicker = lazy(() => import('@/next/features/review/review-picker'));
const ReviewChange = lazy(() => import('@/next/legacy/change').then((m) => ({ default: m.ReviewChange })));

/** The tools of the start page's pane; the ones of a chat are named, not opened. */
export const HOME_TOOL = { review: 'review' } as const;
const CHAT_TOOLS = ['browser', 'files', 'terminal', 'plan'] as const;

let seq = 0;
const nextId = () => `h${Date.now().toString(36)}${(++seq).toString(36)}`;

// ── Changing the pane's state (pure: the tests walk these) ──

/** The review picker in front: the one there is, or a new one. */
export const withReview = (pane: IHomePane, id: string = nextId()): IHomePane => {
  const have = pane.tabs.find((x) => x.kind === HOME_TAB.review);
  if (have) return { ...pane, open: true, active: have.id };
  return { ...pane, open: true, tabs: [...pane.tabs, { id, kind: HOME_TAB.review }], active: id };
};

/** A change in front: the tab already showing it, or a new one. */
export const withChange = (pane: IHomePane, picked: IPicked, id: string = nextId()): IHomePane => {
  const have = pane.tabs.find((x) => x.kind === HOME_TAB.change && x.url === picked.link.url);
  if (have) return { ...pane, open: true, active: have.id };
  const tab: THomeTab = {
    id,
    kind: HOME_TAB.change,
    url: picked.link.url,
    title: picked.title,
    name: picked.name,
    source: picked.source,
    target: picked.target,
  };
  return { ...pane, open: true, tabs: [...pane.tabs, tab], active: id };
};

/** Without the tab; its neighbour comes forward, the tools when none is left. */
export const withoutTab = (pane: IHomePane, id: string): IHomePane => {
  const at = pane.tabs.findIndex((x) => x.id === id);
  if (at < 0) return pane;
  const tabs = pane.tabs.filter((x) => x.id !== id);
  const active = pane.active === id ? (tabs[Math.max(0, at - 1)]?.id ?? '') : pane.active;
  return { ...pane, tabs, active };
};

/** What the agent is told about a change tab. */
export const contextOf = (tab: Extract<THomeTab, { kind: 'change' }>): IReviewContext | null => {
  const link = changeLinkOf(tab.url);
  return link ? { link, title: tab.name, source: tab.source, target: tab.target } : null;
};

const tabLook = (tab: THomeTab) =>
  tab.kind === HOME_TAB.review
    ? { id: tab.id, icon: 'git-pull-request', name: t('next.review.tab') }
    : {
        id: tab.id,
        icon: tab.url.includes('/-/commit/') ? 'git-compare' : 'git-pull-request',
        name: tab.title,
      };

/** «Спросить агента»: a new chat whose first message names the change, opened as soon as the machine makes it. */
const useAskAgent = (machine: MachineId | null, conversations: readonly Conversation[] | null) => {
  const { choice } = useStartChoice(machine);
  const defaultCwd = useDefaultCwd(machine);
  const [busy, setBusy] = useState(false);
  const ask = (ctx: IReviewContext) => {
    if (!machine || busy) return;
    const cwd = startFolder(conversations, machine, defaultCwd ?? null);
    if (!cwd) {
      toast(t('next.review.askNoFolder'), { tone: 'error' });
      return;
    }
    setBusy(true);
    const created = createConversation(machine, {
      where: { cwd },
      provider: choice?.provider ?? 'claude',
      ...(choice?.profile ? { profile: choice.profile } : {}),
      model: choice?.model ? launchModel({ ...choice, model: choice.model }) : null,
      first: { text: askMessage(ctx, t('next.review.askDefault')), refs: [askRef(ctx)] },
    });
    void created.done.then((st) => {
      if (st.k !== 'failed') return;
      setBusy(false);
      toast(t('next.newChat.failed'), { tone: 'error', description: failureText(st.failure) });
    });
    void created.conversation.then((id: ConvId | null) => {
      setBusy(false);
      if (id) goTo({ kind: ROUTE.chat, id });
    });
  };
  return { ask, busy, can: machine !== null };
};

export interface IHomePaneOptions {
  /** The machine the lists and a new chat go to; null while there is none. */
  machine: MachineId | null;
  conversations: readonly Conversation[] | null;
  /** The start page is on screen: the pane, its button and its key are there only then. */
  enabled: boolean;
}

export const useHomePane = ({ machine, conversations, enabled }: IHomePaneOptions) => {
  const state = useHomePaneState();
  const open = enabled && state.open;
  const asker = useAskAgent(machine, conversations);
  const setOpen = (next: boolean) => updateHomePane((s) => (s.open === next ? s : { ...s, open: next }));
  useEffect(() => {
    if (!enabled) return;
    setPaneOpen(open);
    return () => setPaneOpen(false);
  }, [enabled, open]);

  useKeys(KEY_SCOPE.global, { 'global.pane': () => setOpen(!state.open) }, enabled);
  const onEscape = useEffectEvent(() => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) onEscape();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const tab = state.tabs.find((x) => x.id === state.active);
  const groups: IToolGroup[] = [{ id: 'review', label: t('next.review.group') }];
  const tools: ITool[] = [
    {
      id: HOME_TOOL.review,
      group: 'review',
      icon: 'git-pull-request',
      name: t('next.review.tool'),
      hint: t('next.review.toolHint'),
    },
  ];
  const openTool = (id: string) => {
    if (id === HOME_TOOL.review) updateHomePane((s) => withReview(s));
  };
  const openPicked = (picked: IPicked) => updateHomePane((s) => withChange(s, picked));

  const askCtx = tab?.kind === HOME_TAB.change ? contextOf(tab) : null;
  const actions = askCtx && (
    <Button
      size="sm"
      icon="message-square-plus"
      busy={asker.busy}
      disabled={!asker.can}
      onClick={() => asker.ask(askCtx)}
    >
      {t('next.review.ask')}
    </Button>
  );

  const header = enabled ? { open, onToggle: () => setOpen(!open) } : null;
  const drawer = enabled && (
    <PaneDrawer
      open={open}
      onClose={() => setOpen(false)}
      wide={state.maxed}
      width={state.width}
      onWidth={(width) => updateHomePane((s) => (s.width === width ? s : { ...s, width }))}
    >
      <ToolPane
        tabs={state.tabs.map(tabLook)}
        tab={tab?.id ?? TOOLS_TAB}
        maxed={state.maxed}
        onPick={(id) => updateHomePane((s) => ({ ...s, active: id === TOOLS_TAB ? '' : id }))}
        onCloseTab={(id) => updateHomePane((s) => withoutTab(s, id))}
        onToggleMax={() => updateHomePane((s) => ({ ...s, maxed: !s.maxed }))}
        onClose={() => setOpen(false)}
        actions={actions}
      >
        {!tab && (
          <ToolsLauncher
            tools={tools}
            groups={groups}
            head={
              <p className="hx-rp-chatonly">
                {t('next.review.chatOnly', {
                  tools: CHAT_TOOLS.map((x) => t(`next.review.chatTool.${x}`)).join(', '),
                })}
              </p>
            }
            onOpen={openTool}
            onAddress={(address) => {
              // A merge request or a commit opens as a change; any other address waits for a chat's browser.
              const link =
                address.target.kind === 'url'
                  ? changeLinkOf(`${address.target.origin}${address.path}`)
                  : null;
              if (link)
                openPicked({ link, title: changeTitle(link), name: null, source: null, target: null });
              else toast(t('next.review.browserInChat'));
            }}
          />
        )}
        <Suspense fallback={<Skeleton className="hx-rp__skel" />}>
          {tab?.kind === HOME_TAB.review && machine && (
            <ReviewPicker
              key={tab.id}
              machine={machine}
              onOpen={openPicked}
              onSettings={() => goTo({ kind: ROUTE.settings, section: 'connections' })}
            />
          )}
          {tab?.kind === HOME_TAB.review && !machine && (
            <p className="hx-rp__empty">
              <Icon name="cpu" size="sm" /> {t('next.review.noMachine')}
            </p>
          )}
          {tab?.kind === HOME_TAB.change && <ReviewChange key={tab.id} url={tab.url} />}
        </Suspense>
      </ToolPane>
    </PaneDrawer>
  );
  return { header, drawer, open };
};
