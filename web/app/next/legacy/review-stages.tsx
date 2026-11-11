// The stages of the «Ревью кода» app over the current interface's data (the bridge, as local-review.tsx): a merge
// request or commit read through the runtime's change view, and the work of a chat — its worktrees and its delegated
// chats', read on their machines, or a pushed branch from GitLab when the machine is off.
import { useEffect, useMemo, useState } from 'react';
import { appFetch } from '@/lib/app-path';
import {
  fetchChatWork,
  fetchMachineChanges,
  fetchRemoteChanges,
  groupWork,
  mrLabel,
  type IChangeSet,
  type IChatWork,
  type IWorkEntry,
} from '@/lib/chat-work';
import type { IChangeView } from '@/lib/hl-gitlab-ref';
import { Note, PageSkeleton } from '@/next/features/apps/list';
import ReviewApp from '@/next/features/review/app/review-app';
import { WorkPick, type IWorkOption } from '@/next/features/review/app/work-pick';
import { useReviewNotes } from '@/next/features/review/app/use-review-notes';
import type { IReviewSource } from '@/next/features/review/model';
import { changeSetSource, changeViewSource } from '@/next/legacy/review-sources';
import type { ConvId, MachineId } from '@/next/protocol/v2';
import { goTo, ROUTE } from '@/next/routes/routes';
import { Button } from '@/next/ui/button';
import { t } from '@/next/i18n';

// ── a merge request or a commit ──

type TView = { k: 'loading' } | { k: 'failed'; text: string } | { k: 'ready'; view: IChangeView };

const loadView = async (url: string): Promise<TView> => {
  try {
    const response = await appFetch(`/api/platform/change-view?${new URLSearchParams({ url })}`);
    if (response.ok) return { k: 'ready', view: (await response.json()) as IChangeView };
    const said = await response
      .json()
      .then((body: { error?: unknown }) => (typeof body?.error === 'string' ? body.error : null))
      .catch(() => null);
    return { k: 'failed', text: said ?? t('next.reviewApp.httpError', { status: response.status }) };
  } catch {
    return { k: 'failed', text: t('next.reviewApp.offlineText') };
  }
};

const useChangeView = (url: string) => {
  const [state, setState] = useState<{ url: string; view: TView } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    void loadView(url).then((view) => {
      if (live) setState({ url, view });
    });
    return () => {
      live = false;
    };
  }, [url, attempt]);
  const view: TView = state?.url === url ? state.view : { k: 'loading' };
  return { view, retry: () => setAttempt((n) => n + 1) };
};

const OpenLink = ({ url, provider }: { url: string; provider: string }) => (
  <a className="hx-rvapp__out" href={url} target="_blank" rel="noopener noreferrer">
    {provider === 'github' ? 'GitHub' : 'GitLab'}
    <span aria-hidden="true">↗</span>
  </a>
);

export const MrStage = ({ url }: { url: string }) => {
  const { view, retry } = useChangeView(url);
  const ready = view.k === 'ready' ? view.view : null;
  const source = useMemo(
    () => (ready && !ready.limited && ready.kind !== 'issue' ? changeViewSource(ready) : null),
    [ready],
  );
  if (view.k === 'loading') return <StageSkeleton />;
  if (view.k === 'failed')
    return <Note icon="wifi-off" title={t('next.reviewApp.notRead')} text={view.text} onRetry={retry} />;
  if (view.view.limited)
    return (
      <Note
        icon="key-round"
        title={t('next.reviewApp.notRead')}
        text={t(`next.reviewApp.limit.${view.view.limited}`)}
        action={<OpenLink url={view.view.url} provider={view.view.provider} />}
      />
    );
  if (!source || source.files.length === 0)
    return <Note icon="git-compare" title={t('next.reviewApp.noChanges')} text={view.view.title} />;
  return (
    <ReviewApp
      source={source}
      threads={view.view.comments}
      actions={<OpenLink url={view.view.url} provider={view.view.provider} />}
    />
  );
};

// ── the work of a chat ──

const StageSkeleton = () => (
  <div className="hx-rvapp__wait" aria-busy="true">
    <PageSkeleton />
  </div>
);

type TSet =
  { k: 'loading' } | { k: 'offline' } | { k: 'failed'; text: string } | { k: 'ready'; set: IChangeSet };

const LOADING: TSet = { k: 'loading' };

const entryKey = (e: IWorkEntry) => `${e.machineId ?? ''}\u0000${e.conv}\u0000${e.worktree}`;

export const WorkStage = ({ machine, chat, wt }: { machine: MachineId; chat: ConvId; wt: string | null }) => {
  const notes = useReviewNotes(machine, chat);
  const [work, setWork] = useState<{ chat: string; work: IChatWork | null } | null>(null);
  useEffect(() => {
    let live = true;
    void fetchChatWork(chat).then((got) => {
      if (live) setWork({ chat, work: got });
    });
    return () => {
      live = false;
    };
  }, [chat]);
  const current = work?.chat === chat ? work.work : undefined;
  const entries = useMemo(
    () => (current ? groupWork(current.entries).flatMap((repo) => repo.worktrees) : []),
    [current],
  );
  const entry = entries.find((e) => e.worktree === wt) ?? entries[0] ?? null;
  const offline = entry?.machineId
    ? current?.machines.find((m) => m.id === entry.machineId)?.state === 'offline'
    : false;

  const [loaded, setLoaded] = useState<{ key: string; set: TSet } | null>(null);
  const key = entry ? entryKey(entry) : '';
  useEffect(() => {
    if (!entry) return;
    if (offline) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the machine is known off: nothing to ask it
      setLoaded({ key, set: { k: 'offline' } });
      return;
    }
    let live = true;
    fetchMachineChanges(entry)
      .then((set) => {
        if (live) setLoaded({ key, set: set ? { k: 'ready', set } : { k: 'offline' } });
      })
      .catch(() => {
        if (live) setLoaded({ key, set: { k: 'offline' } });
      });
    return () => {
      live = false;
    };
  }, [entry, key, offline]);
  const set: TSet = loaded?.key === key ? loaded.set : LOADING;

  const fromForge = () => {
    if (!entry) return;
    setLoaded({ key, set: { k: 'loading' } });
    fetchRemoteChanges(entry)
      .then((got) => setLoaded({ key, set: { k: 'ready', set: got } }))
      .catch((e: unknown) =>
        setLoaded({ key, set: { k: 'failed', text: e instanceof Error ? e.message : String(e) } }),
      );
  };

  const source: IReviewSource | null = useMemo(
    () => (set.k === 'ready' && entry ? changeSetSource(set.set, entry) : null),
    [set, entry],
  );

  if (current === undefined) return <StageSkeleton />;
  if (!entry)
    return (
      <Note icon="git-branch" title={t('next.reviewApp.noWork')} text={t('next.reviewApp.noWorkText')} />
    );

  const options: IWorkOption[] = entries.map((e) => ({
    key: e.worktree,
    name: e.worktree.replace(/\/+$/, '').split('/').at(-1) ?? e.worktree,
    branch: e.branch ?? null,
    mr: e.mr ? mrLabel(e.mr) : null,
    delegated: e.conv !== chat,
  }));
  const pick =
    options.length > 1 ? (
      <WorkPick
        options={options}
        current={entry.worktree}
        onPick={(to) => goTo({ kind: ROUTE.review, chat, wt: to }, { replace: true })}
      />
    ) : null;

  if (set.k === 'loading') return <StageSkeleton />;
  if (set.k === 'offline' || set.k === 'failed')
    return (
      <Note
        icon="wifi-off"
        title={t('next.reviewApp.machineOff')}
        text={set.k === 'failed' ? set.text : t('next.reviewApp.machineOffText')}
        action={
          entry.remote && entry.branch ? (
            <Button size="sm" icon="git-branch" onClick={fromForge}>
              {t('next.reviewApp.fromForge')}
            </Button>
          ) : undefined
        }
      />
    );
  if (!source || source.files.length === 0)
    return (
      <Note icon="git-compare" title={t('next.reviewApp.noChanges')} text={entry.branch ?? entry.worktree} />
    );
  return (
    <ReviewApp
      source={source}
      pick={pick}
      notes={notes}
      worktree={entry.worktree}
      actions={entry.mr ? <OpenLink url={entry.mr} provider="gitlab" /> : undefined}
    />
  );
};
