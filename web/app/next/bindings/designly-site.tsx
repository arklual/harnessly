// An open design over the machine: the project from the library, its boards as the pages, tabs with their own
// history, and the page on screen opened in a preview slot — every load asks the runtime for a fresh entry, so the
// slot's own login never stands between the person and the board.
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import SiteView, { type ISitePage, type ISiteTab } from '@/next/features/designly/site-view';
import {
  boardHref,
  fetchLibrary,
  isPublicAddress,
  keptLibrary,
  type IDesign,
  type IDesignLibrary,
} from '@/next/features/designly/api';
import { openPreview } from '@/next/core/net/preview';
import type { IStageOptions } from '@/next/bindings/site-stage';
import { usePaneChatStage, useSiteOnlyStage, type IStageWithChat } from '@/next/bindings/pane-stage';
import { useTabState, useTabTitle } from '@/next/stores/tabs';
import { useChatPaneView } from '@/next/stores/pane-state';
import { ROUTE, routePath } from '@/next/routes/routes';
import { useLinkRestored } from '@/next/stores/connection';
import type { ConvId, MachineId } from '@/next/protocol/v2';
import { toast } from '@/next/ui/toast';
import { t } from '@/next/i18n';
import { onOpenNotePage, takeNoteBoard } from '@/next/features/designly/open-note';

/** The slot the open design's page lives in; «open outside» takes the next one so the two do not fight. */
const PAGE_SLOT = 1;
const OUTSIDE_SLOT = 2;
/** In the pane the chat's own browser tabs take the first slots of ports (3 is theirs): the pane's design takes these. */
const PANE_PAGE_SLOT = 4;
const PANE_OUTSIDE_SLOT = 5;

interface IProject {
  design: IDesign;
  port: number;
  /** Where the project's conversations work (the runtime lists the ones in it as the design's). */
  dir: string;
}

const pagesOf = (design: IDesign): ISitePage[] =>
  design.boards.map((b) => ({ path: b.path, name: b.title || b.path }));

/** An older runtime does not say which other chats worked on a design. */
const NO_TOUCHED: readonly string[] = [];

let tabSeq = 0;
/** Unique across reloads too: the window's tab keeps the design's tabs (useTabState). */
const newTab = (path: string): ISiteTab => ({
  id: `t${Date.now().toString(36)}${(++tabSeq).toString(36)}`,
  hist: [path],
  hi: 0,
});

/** The project of the design in a library read; null when the design is not in it. */
const projectIn = (library: IDesignLibrary, id: string): IProject | null => {
  const design = library.designs.find((d) => d.id === id);
  if (!design) return null;
  return { design, port: library.port, dir: `${library.root.replace(/\/+$/, '')}/${design.id}` };
};

export interface IDesignlySiteProps {
  machine: MachineId;
  id: string;
  /** The chat the person came from: the design's chat column shows it. */
  chat?: string | null;
  maxed: boolean;
  onToggleMax: () => void;
  onOpenDrawer: () => void;
  /** The project is not in the library (deleted, wrong address). */
  onMissing: () => void;
}

/** The design in the right pane: the chat it sits beside edits it; the way back is to the library. */
interface IPane {
  conv: ConvId;
  onBack: () => void;
}

interface IBodyProps extends IDesignlySiteProps {
  pane?: IPane;
}

/** The address a design is opened at on its own page: what «Поделиться» gives and the phone's code points to. */
const designAddress = (id: string) => new URL(routePath({ kind: ROUTE.site, id }), window.location.href).href;

const DesignlySiteBody = ({
  machine,
  id,
  chat = null,
  maxed,
  onToggleMax,
  onOpenDrawer,
  onMissing,
  pane,
}: IBodyProps) => {
  // The library the home has just read starts the design: its page is asked for at once, the library is read anew behind.
  const [start] = useState(() => {
    const kept = keptLibrary(machine);
    const known = kept ? projectIn(kept, id) : null;
    const board = known?.design.boards[0];
    return { project: known, tab: board ? newTab(board.path) : null };
  });
  const [project, setProject] = useState<IProject | null>(start.project);
  const [loadError, setLoadError] = useState<string | null>(null);
  // The design's own tabs and their history belong to the window's tab, in a pane to the chat beside it: switching
  // back finds the same page.
  const paneConv = pane?.conv ?? null;
  const windowTabs = useTabState<ISiteTab[]>(`site:${id}:tabs`, start.tab ? [start.tab] : []);
  const windowTab = useTabState(`site:${id}:tab`, start.tab?.id ?? '');
  const chatTabs = useChatPaneView<ISiteTab[]>(paneConv, `site:${id}:tabs`, start.tab ? [start.tab] : []);
  const chatTab = useChatPaneView(paneConv, `site:${id}:tab`, start.tab?.id ?? '');
  const [tabs, setTabs] = paneConv === null ? windowTabs : chatTabs;
  const [tab, setTab] = paneConv === null ? windowTab : chatTab;
  /** The slot's answer for the page it was asked for; a stale one (another page, a reload) does not count. */
  const [slot, setSlot] = useState<{
    key: string;
    src: string | null;
    /** The page at the slot's plain address: once the slot's cookie is set, more frames show it without a ticket. */
    plain: string | null;
    /** The slot's origin: the key of the runtime's DevTools record of the page. */
    origin: string | null;
    error: string | null;
  } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const seeded = useRef(tabs.length > 0);
  // The link coming back reads the library again, quietly: the open design stays as it is.
  const restored = useLinkRestored(machine);
  // The window's tab is named by the page a design is open on; in a pane the chat names it.
  useTabTitle(routePath({ kind: ROUTE.site, id }), pane ? null : (project?.design.title ?? null));
  const pageSlot = pane ? PANE_PAGE_SLOT : PAGE_SLOT;
  const outsideSlot = pane ? PANE_OUTSIDE_SLOT : OUTSIDE_SLOT;
  // What a share and the phone's code give: the design's own page, not the chat the pane is in.
  const shareUrl = pane ? designAddress(id) : window.location.href;

  useEffect(() => {
    const abort = new AbortController();
    fetchLibrary(machine, abort.signal).then(
      (library) => {
        const read = projectIn(library, id);
        if (!read) {
          onMissing();
          return;
        }
        setProject(read);
        const board = read.design.boards[0];
        if (!seeded.current && board) {
          seeded.current = true;
          const first = newTab(board.path);
          setTabs([first]);
          setTab(first.id);
        }
      },
      (failure: Error) => {
        if (!abort.signal.aborted) setLoadError(failure.message);
      },
    );
    return () => abort.abort();
    // onMissing is the host's; a new one each render must not load the library again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machine, id, attempt, restored]);

  const shownTab = tabs.find((x) => x.id === tab) ?? tabs[0];
  const shownPath = shownTab?.hist[shownTab.hi] ?? '';
  // A design is on its own page or in a pane for as long as it is open: which stage it has never changes.
  const useStage: (options: IStageOptions) => IStageWithChat = pane ? usePaneChatStage : useSiteOnlyStage;
  const { stage, chat: paneChat } = useStage({
    machine,
    design: id,
    fromChat: chat,
    dir: project?.dir ?? null,
    touched: project?.design.touchedBy ?? NO_TOUCHED,
    title: project?.design.title ?? '',
    pageUrl: boardHref(id, shownPath),
    port: project?.port ?? null,
    onOpenDrawer,
  });

  const current = tabs.find((x) => x.id === tab) ?? tabs[0];
  const path = current?.hist[current.hi] ?? null;
  const port = project?.port ?? null;

  const slotKey = `${port}|${path}|${reloadKey}`;
  const src = slot?.key === slotKey ? slot.src : null;
  const plainSrc = slot?.key === slotKey ? slot.plain : null;
  const slotOrigin = slot?.key === slotKey ? slot.origin : null;
  const slotError = slot?.key === slotKey ? slot.error : null;

  useEffect(() => {
    if (port === null || path === null) return;
    let live = true;
    const key = `${port}|${path}|${reloadKey}`;
    openPreview(machine, { kind: 'port', port }, pageSlot, boardHref(id, path)).then(
      (opened) =>
        live &&
        setSlot({
          key,
          src: opened.enterUrl,
          plain: new URL(boardHref(id, path), opened.origin).href,
          origin: opened.origin,
          error: null,
        }),
      (failure: Error) =>
        live && setSlot({ key, src: null, plain: null, origin: null, error: failure.message }),
    );
    return () => {
      live = false;
    };
  }, [machine, port, id, path, reloadKey, pageSlot]);

  const copyLink = () => {
    navigator.clipboard
      ?.writeText(shareUrl)
      .then(() => toast(t('next.site.linkCopied')))
      .catch((failure: Error) =>
        toast(t('next.site.copyFailed'), { tone: 'error', description: failure.message }),
      );
  };

  const updateTab = useCallback(
    (change: (x: ISiteTab) => ISiteTab) =>
      setTabs((list) => list.map((x) => (x.id === (current?.id ?? '') ? change(x) : x))),
    [current?.id, setTabs],
  );

  // A sent note's chip asked for one of this design's pages (open-note.ts): the open tab turns to it, or the first tab
  // is that page.
  const turnTo = useEffectEvent((board: string) => {
    seeded.current = true;
    if (!current) {
      const first = newTab(board);
      setTabs([first]);
      setTab(first.id);
      return;
    }
    updateTab((x) =>
      x.hist[x.hi] === board ? x : { ...x, hist: [...x.hist.slice(0, x.hi + 1), board], hi: x.hi + 1 },
    );
  });
  useEffect(() => {
    const take = () => {
      const board = takeNoteBoard(id);
      if (board !== null) turnTo(board);
    };
    take();
    return onOpenNotePage((place) => {
      if (place.design === id) take();
    });
  }, [id]);

  if (loadError !== null && project === null) {
    return (
      <SiteView
        title=""
        pages={[]}
        tabs={[]}
        tab=""
        src={null}
        error={loadError}
        reloadKey={0}
        onPickTab={() => undefined}
        onCloseTab={() => undefined}
        onNewTab={() => undefined}
        onNavigate={() => undefined}
        onHistory={() => undefined}
        onReload={() => undefined}
        onOpenOutside={() => undefined}
        onCopyLink={() => undefined}
        onRetry={() => {
          setLoadError(null);
          setAttempt((n) => n + 1);
        }}
        onOpenDrawer={onOpenDrawer}
        onToggleMax={onToggleMax}
        maxed={maxed}
      />
    );
  }

  return (
    <SiteView
      title={project?.design.title ?? ''}
      pages={project ? pagesOf(project.design) : []}
      tabs={tabs}
      tab={current?.id ?? ''}
      src={src}
      plainSrc={plainSrc}
      phoneUrl={isPublicAddress(shareUrl) ? shareUrl : null}
      error={slotError}
      reloadKey={reloadKey}
      onPickTab={setTab}
      onCloseTab={(closing) => {
        const at = tabs.findIndex((x) => x.id === closing);
        const next = tabs.filter((x) => x.id !== closing);
        setTabs(next);
        if (closing === current?.id && next.length > 0) setTab(next[Math.max(0, at - 1)].id);
      }}
      onNewTab={(page) => {
        const added = newTab(page);
        setTabs((list) => [...list, added]);
        setTab(added.id);
      }}
      onNavigate={(page) =>
        updateTab((x) =>
          x.hist[x.hi] === page ? x : { ...x, hist: [...x.hist.slice(0, x.hi + 1), page], hi: x.hi + 1 },
        )
      }
      onHistory={(step) =>
        updateTab((x) => ({ ...x, hi: Math.max(0, Math.min(x.hist.length - 1, x.hi + step)) }))
      }
      onReload={() => setReloadKey((n) => n + 1)}
      onOpenOutside={() => {
        if (port === null || path === null) return;
        openPreview(machine, { kind: 'port', port }, outsideSlot, boardHref(id, path)).then(
          (slot) => window.open(slot.enterUrl, '_blank', 'noopener'),
          (failure: Error) =>
            toast(t('next.site.openFailed'), { tone: 'error', description: failure.message }),
        );
      }}
      onCopyLink={copyLink}
      onRetry={() => setReloadKey((n) => n + 1)}
      onOpenDrawer={onOpenDrawer}
      onToggleMax={onToggleMax}
      maxed={maxed}
      stage={stage}
      pane={pane && { onShare: copyLink, chat: paneChat }}
      devtools={{ machine, slot: slotOrigin, artifact: id }}
    />
  );
};

const DesignlySite = (props: IDesignlySiteProps) => <DesignlySiteBody {...props} />;

export interface IDesignlyPaneSiteProps {
  machine: MachineId;
  id: string;
  /** The chat the pane is beside: it edits the design, its field gets the notes. */
  conv: ConvId;
  onBack: () => void;
}

/** A design opened in the right pane: the full viewer, with the chat on its left as the one that edits it. */
export const DesignlyPaneSite = ({ machine, id, conv, onBack }: IDesignlyPaneSiteProps) => (
  <DesignlySiteBody
    machine={machine}
    id={id}
    chat={conv}
    maxed={false}
    onToggleMax={() => undefined}
    onOpenDrawer={() => undefined}
    onMissing={onBack}
    pane={{ conv, onBack }}
  />
);

export default DesignlySite;
