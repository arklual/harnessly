// The deck's shell: bar, strip, stage, panel and the scenes of a deck (create, edit, show, record, done, montage,
// link), with the state attributes the board defines (data-screen, data-panel, data-pick, data-full, data-drag,
// data-lmode, data-es, data-embed, data-paused). The shell holds what the parts share — the screen, the slide on
// screen, the panel's mode and tab, the selected and hovered block, the open popover or sheet — and talks to the board
// on screen through the deck bridge: it turns the board's deck mode on, writes hand edits (text, style, move) into the
// board's source through the patch route, and shows the frame, grip and guides of the blocks.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ISiteAccess, ISiteStage } from '@/next/features/designly/site-view';
import type { MachineId } from '@/next/protocol/v2';
import { t } from '@/next/i18n';
import { toast } from '@/next/ui/toast';
import { useMedia } from '@/next/ui/use-media';
import { usePresence, usePresentFlag, PRESENCE, type TPresenceState } from '@/next/ui/presence';
import { goTo, ROUTE } from '@/next/routes/routes';
import { putDeckSettingsLocal, putDeckSlide, useDeck } from '@/next/stores/deck';
import { thumbPath } from '@/next/features/designly/api';
import { patchDeck, putDeckNotes, putDeckSettings } from '@/next/features/designly/deck/api';
import type { TDeckBoardMessage, TDeckMode } from '@/next/features/designly/deck/bridge';
import {
  DECK_OPENS,
  DECK_PANEL,
  DECK_SCREEN,
  DECK_TAB,
  type IDeckContext,
  type IDeckPanelProps,
  type IDeckSettings,
  type TDeckExport,
  type TDeckLayout,
  type TDeckOpens,
  type TDeckPanelMode,
  type TDeckPatch,
  type TDeckScreen,
  type TDeckTab,
} from '@/next/features/designly/deck/types';
import { DECK_BOARD_H, DECK_BOARD_W, deckIndexOf, deckStep } from '@/next/features/designly/deck/layout';
import {
  DECK_KEY,
  deckKeyAction,
  useDeckKeys,
  type TDeckKey,
} from '@/next/features/designly/deck/use-deck-keys';
import { useDeckBridge } from '@/next/features/designly/deck/use-deck-bridge';
import DeckBar from '@/next/features/designly/deck/deck-bar';
import DeckStrip from '@/next/features/designly/deck/deck-strip';
import DeckStage from '@/next/features/designly/deck/deck-stage';
import DeckOverlay, { type IDeckDrag, type IDeckHover } from '@/next/features/designly/deck/deck-overlay';
import DeckToolbar, {
  type IDeckSelection,
  type IDeckTextLook,
} from '@/next/features/designly/deck/deck-toolbar';
import { DeckNotesLine, DeckPager, type IDeckSubsDictation } from '@/next/features/designly/deck/deck-subs';
import DeckStyle, { DECK_THEMES, deckTheme, useThemeVars } from '@/next/features/designly/deck/deck-style';
import DeckMenu, { exportDeck, lastRecording } from '@/next/features/designly/deck/deck-menu';
import DeckMdock from '@/next/features/designly/deck/deck-mdock';
import DeckToast, { deckToast } from '@/next/features/designly/deck/deck-toast';
import { DECK_SHEET_EXIT_MS, EditSheet } from '@/next/features/designly/deck/deck-sheets';

export interface IDeckBoard {
  path: string;
  title: string;
}

export interface IDeckViewProps {
  machine: MachineId;
  /** The project's id: the deck routes' `artifact`. */
  id: string;
  title: string;
  /** The deck's boards in the order of its pages; the deck's own state (notes, comments) comes from the store. */
  boards: readonly IDeckBoard[];
  /** The board on screen; null before the project is read. */
  path: string | null;
  onGo: (path: string) => void;
  /** The frame address of the board on screen: on the first frame it is the slot's ticket address. Null while the slot opens. */
  src: string | null;
  /**
   * The plain address of any board in the open slot (a second frame for the crossfade, the next slide's mini), valid
   * once the first frame has loaded `src`; null before the slot is open.
   */
  frameSrc: (path: string) => string | null;
  slotError: string | null;
  onReload: () => void;
  /** The site's stage: its `chat` is the panel's Чат tab, `context` and `ask` talk to it. */
  stage?: ISiteStage;
  /** Set in the right pane beside a chat: the compact column (`data-embed`), its chat is the host's. */
  pane?: { onBack: () => void };
  access?: ISiteAccess;
  maxed: boolean;
  onToggleMax: () => void;
  onOpenDrawer: () => void;
  /** What shows until the shell is built: the site view of the same project. */
  fallback: ReactNode;
  /** The deck's state could not be read: why (the shell still shows the boards). */
  deckError?: string | null;
}

/** The board's breakpoints (not the app's): ≤560 is a phone. */
export const DECK_PHONE_QUERY = '(max-width: 560px)';

const POP = { style: 'style', menu: 'menu' } as const;
type TPop = (typeof POP)[keyof typeof POP];
const POP_EXIT_MS = 160;

/** The phone's sheets; the comment's and the notes' are the panel's (WP4), the edit sheet is the shell's. */
export const DECK_SHEET = { edit: 'edit', notes: 'notes', comment: 'comment' } as const;
export type TDeckSheet = (typeof DECK_SHEET)[keyof typeof DECK_SHEET];

/** A press on the toolbar takes the focus out of the board: the deselect it causes within this time is ignored. */
const HOLD_MS = 400;
/** The composer of a panel opening takes this long to be there, ms. */
const FOCUS_DELAY_MS = 60;
/** The panel's exit, ms (docked; a phone's sheet takes 240). */
const PANEL_EXIT_MS = 170;

const MODE_OF: Partial<Record<TDeckScreen, TDeckMode>> = {
  edit: 'edit',
  show: 'show',
  rec: 'rec',
  link: 'guest',
};

const LAYOUT_KEYS = {
  cover: 'next.deck.style.layoutCover',
  statement: 'next.deck.style.layoutStatement',
  list: 'next.deck.style.layoutList',
  cards: 'next.deck.style.layoutCards',
} as const satisfies Record<TDeckLayout, string>;

/** Focuses the chat's field: the panel's in the shell, the host chat's in the sidebar. */
const focusComposer = (scope: ParentNode | null) =>
  setTimeout(
    () => scope?.querySelector<HTMLTextAreaElement>('.hx-composer__input')?.focus({ preventScroll: true }),
    FOCUS_DELAY_MS,
  );

/**
 * The left panel's place until the panel (WP4's deck-panel.tsx) is wired in: the same props, the site's chat in its
 * body, and the dock/float/off modes with their exit.
 */
const DeckPanel = ({ mode, stage, phone }: IDeckPanelProps) => {
  const { mounted, state } = usePresentFlag(
    mode !== DECK_PANEL.off,
    phone ? DECK_SHEET_EXIT_MS : PANEL_EXIT_MS,
  );
  if (!mounted) return null;
  return (
    <section
      className="hx-deck-panel-slot"
      data-closing={state === PRESENCE.closing ? '1' : undefined}
      aria-label={t('next.deck.bar.panel')}
    >
      {stage}
    </section>
  );
};

/** The notes sheet's place until WP4's NotesSheet is wired in. */
const NotesSheetSlot = (_: { state: TPresenceState; onDone: () => void }) => null;

const DeckView = (props: IDeckViewProps) => {
  const { machine, id, title, boards, path, onGo, src, stage, pane, access, deckError = null } = props;
  const deck = useDeck(id) ?? null;
  const phone = useMedia(DECK_PHONE_QUERY);
  const embed = pane !== undefined;
  const rootRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);

  const [screen, setScreen] = useState<TDeckScreen>(DECK_SCREEN.edit);
  const [panel, setPanel] = useState<TDeckPanelMode>(phone ? DECK_PANEL.off : DECK_PANEL.dock);
  const [tab, setTab] = useState<TDeckTab>(DECK_TAB.chat);
  // A phone hides the panel, a wide window brings it back docked (the board's resize rule).
  const [wasPhone, setWasPhone] = useState(phone);
  if (wasPhone !== phone) {
    setWasPhone(phone);
    setPanel(phone ? DECK_PANEL.off : DECK_PANEL.dock);
  }
  const [pop, setPop] = useState<TPop | null>(null);
  const shownPop = usePresence(pop, POP_EXIT_MS);
  const [sheet, setSheet] = useState<TDeckSheet | null>(null);
  const shownSheet = usePresence(sheet, DECK_SHEET_EXIT_MS);
  const [picking, setPicking] = useState(false);
  const [sel, setSel] = useState<IDeckSelection | null>(null);
  const [hover, setHover] = useState<IDeckHover | null>(null);
  const [drag, setDrag] = useState<IDeckDrag | null>(null);
  const [grip, setGrip] = useState(false);
  const [subsOn, setSubsOn] = useState(true);
  const [lmode, setLmode] = useState<TDeckOpens>(DECK_OPENS.slides);
  const [lfull, setLfull] = useState(false);
  const [board, setBoard] = useState<{ w: number; h: number } | null>(null);
  /** What the person set on blocks this session, by `<page>:<tpl>`. */
  const [looks, setLooks] = useState<Record<string, IDeckTextLook>>({});
  /** The layout asked of the agent per slide. */
  const [layouts, setLayouts] = useState<Record<string, TDeckLayout>>({});
  /** Bumped by every own write to a board: the strip's pictures are drawn anew. */
  const [edits, setEdits] = useState(0);
  const heldAt = useRef(0);
  /** The pointer is on the block frame's buttons; the board said «over nothing» meanwhile. */
  const hot = useRef(false);
  const lostHover = useRef(false);

  const index = deckIndexOf(boards, path);
  const total = boards.length;
  const current = boards[index] ?? null;
  const slide = deck?.slides.find((s) => s.path === current?.path) ?? deck?.slides[index] ?? null;
  const n = index + 1;
  const w = board?.w ?? slide?.w ?? DECK_BOARD_W;
  const h = board?.h ?? slide?.h ?? DECK_BOARD_H;
  const edit = screen === DECK_SCREEN.edit;
  const ctx: IDeckContext = { slide: n, label: sel?.label ?? null };
  const ctxLabel = sel
    ? `${t('next.deck.stage.slide', { n })} · ${sel.label}`
    : t('next.deck.stage.slide', { n });
  // The team's open comments; the guests' are merged in by the panel (WP4).
  const openComments = deck ? deck.comments.filter((c) => !c.resolved).length : 0;
  const themeRef = useThemeVars<HTMLDivElement>(
    deck ? deckTheme(deck.settings).vars : DECK_THEMES[0].vars,
    deck?.settings.font,
  );

  // A new slide starts with nothing selected or hovered; the board says its size again when it is ready.
  const [shownPath, setShownPath] = useState(path);
  if (shownPath !== path) {
    setShownPath(path);
    setSel(null);
    setHover(null);
    setDrag(null);
    if (sheet === DECK_SHEET.edit) setSheet(null);
  }
  // Leaving the editor drops what belongs to it.
  const [shownScreen, setShownScreen] = useState(screen);
  if (shownScreen !== screen) {
    setShownScreen(screen);
    setSel(null);
    setHover(null);
    setPop(null);
    setSheet(null);
    setPicking(false);
  }

  const go = (to: number) => {
    const target = boards[to];
    if (target && target.path !== path) onGo(target.path);
  };
  const step = (by: number) => {
    const to = deckStep(index, by, total);
    if (to !== null) go(to);
  };
  const togglePop = (which: TPop) => setPop((now) => (now === which ? null : which));
  const openPanel = (on: TDeckTab) => {
    setTab(on);
    setPanel((now) => (now === DECK_PANEL.off ? DECK_PANEL.dock : now));
  };
  const back = () => {
    if (!edit) {
      setScreen(DECK_SCREEN.edit);
      setLfull(false);
      return;
    }
    if (pane) pane.onBack();
    else goTo({ kind: ROUTE.designly });
  };
  const startPick = () => {
    setPop(null);
    setSel(null);
    setPicking(true);
  };
  const ask = (words: string) => stage?.ask?.(words);
  /** «Попросить…»: the chat about the block, its field in focus. */
  const askAgent = () => {
    if (embed) {
      stage?.context?.({ label: ctxLabel, text: sel?.label ?? '' });
      focusComposer(document);
      return;
    }
    openPanel(DECK_TAB.chat);
    focusComposer(rootRef.current);
  };
  const shorter = () => {
    if (!sel) return;
    deckToast(t('next.deck.toolbar.shorterToast'));
    ask(t('next.deck.toolbar.shorterAsk', { n, label: sel.label }));
  };

  /** Writes a hand edit into the board on screen; the refusals are said, the board redraws itself on success. */
  const patch = (change: TDeckPatch) => {
    if (!slide) return;
    patchDeck(machine, id, slide.id, change).then(
      (result) => {
        if (result.ok) {
          setEdits((v) => v + 1);
          return;
        }
        toast(t(result.code === 'dynamic' ? 'next.deck.edit.dynamic' : 'next.deck.edit.changed'), {
          tone: 'warning',
        });
      },
      (failure: Error) => toast(t('next.deck.edit.failed'), { tone: 'error', description: failure.message }),
    );
  };

  const styleBlock = (prop: string, value: string | null) => {
    if (!sel || !slide) return;
    const key = `${slide.id}:${sel.tpl}`;
    bridge.post({ type: 'tk:deck-style', tpl: sel.tpl, prop, value });
    const look = looks[key] ?? {};
    const next: IDeckTextLook = { ...look };
    if (prop === 'font-weight') next.bold = value !== null;
    if (prop === 'font-style') next.italic = value !== null;
    if (prop === 'color') next.color = value;
    if (prop === 'font-size' && value) next.size = Number.parseFloat(value);
    if (prop === 'font-family') {
      const font = Object.entries({ inter: 'Inter', golos: 'Golos', serif: 'Georgia' }).find(([, head]) =>
        value?.includes(head),
      );
      if (font) next.font = font[0] as IDeckTextLook['font'];
    }
    setLooks({ ...looks, [key]: next });
    patch({ op: 'style', tpl: sel.tpl, style: { [prop]: value } });
  };

  const onBoard = (message: TDeckBoardMessage) => {
    switch (message.k) {
      case 'ready':
        setBoard({ w: message.w, h: message.h });
        return;
      case 'hover':
        if (drag !== null || !edit || picking) return;
        if (message.tpl === null || message.rect === null) {
          lostHover.current = true;
          if (!hot.current) setHover(null);
          return;
        }
        lostHover.current = false;
        setHover({
          tpl: message.tpl,
          name: message.name,
          rect: message.rect,
          moved: message.moved,
          movable: message.movable,
          tx: message.tx,
          ty: message.ty,
        });
        return;
      case 'select':
        if (!edit || picking) return;
        setSel({
          tpl: message.tpl,
          label: message.label,
          kind: message.kind,
          size: message.size,
          rect: message.rect,
        });
        if (phone) setSheet(DECK_SHEET.edit);
        return;
      case 'tap':
        if (edit && phone && !picking) setSheet(DECK_SHEET.edit);
        return;
      case 'deselect':
        if (Date.now() - heldAt.current < HOLD_MS || sheet === DECK_SHEET.edit) return;
        setSel(null);
        return;
      case 'text':
        if (message.html !== message.was)
          patch({ op: 'text', tpl: message.tpl, was: message.was, html: message.html });
        return;
      case 'dynamic':
        toast(t('next.deck.edit.dynamic'));
        return;
      case 'drag': {
        const moved: IDeckDrag = { tpl: message.tpl, x: message.x, y: message.y, guides: message.guides };
        if (!message.end) {
          setDrag(moved);
          return;
        }
        setDrag(null);
        patch({ op: 'move', tpl: moved.tpl, x: moved.x, y: moved.y });
        return;
      }
      default:
        // hit, pointer: the comments' and the show's (WP4, WP8).
        return;
    }
  };

  const onKey = (key: TDeckKey) => {
    switch (key) {
      case DECK_KEY.next:
        step(1);
        return;
      case DECK_KEY.prev:
        step(-1);
        return;
      case DECK_KEY.comment:
        startPick();
        return;
      case DECK_KEY.full:
        setLmode(DECK_OPENS.slides);
        setLfull(true);
        return;
      case DECK_KEY.show:
        setScreen(DECK_SCREEN.show);
        return;
      case DECK_KEY.rec:
        setScreen(DECK_SCREEN.rec);
        go(0);
        return;
      case DECK_KEY.escape:
        if (picking || lfull) {
          setPicking(false);
          setLfull(false);
          return;
        }
        if (screen === DECK_SCREEN.show || screen === DECK_SCREEN.rec || screen === DECK_SCREEN.cut) {
          setScreen(DECK_SCREEN.edit);
          return;
        }
        if (sheet !== null) {
          setSheet(null);
          return;
        }
        setPop(null);
        setSel(null);
    }
  };

  const bridge = useDeckBridge(frameRef, src, onBoard, (key) => {
    const action = deckKeyAction(key, screen);
    if (action !== null) onKey(action);
  });
  useDeckKeys(true, screen, onKey);

  // The board on screen is in the deck's mode of the screen; a board loaded later is told when it loads.
  const mode = MODE_OF[screen] ?? null;
  const tellMode = () => {
    if (mode !== null) bridge.post({ type: 'tk:deck', on: true, mode });
  };
  useEffect(() => {
    if (mode !== null) bridge.post({ type: 'tk:deck', on: true, mode });
    // bridge.post reads the frame on screen through a ref; only the mode changing must send it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const saveNotes = async (text: string) => {
    if (!slide) return;
    putDeckSlide(id, await putDeckNotes(machine, id, slide.id, text));
  };
  const saveSettings = async (change: Partial<IDeckSettings>) => {
    putDeckSettingsLocal(id, await putDeckSettings(machine, id, change));
  };
  const pickLayout = (layout: TDeckLayout) => {
    if (!slide) return;
    setLayouts({ ...layouts, [slide.id]: layout });
    ask(t('next.deck.style.layoutAsk', { n, layout: t(LAYOUT_KEYS[layout]) }));
  };
  const runExport = (format: TDeckExport) => {
    setPop(null);
    const rec = format === 'mp4' && deck ? (lastRecording(deck) ?? undefined) : undefined;
    void exportDeck(machine, id, format, rec);
  };
  // Until WP4's dictation is wired in, the notes' mic opens the notes, where the panel's own dictation is.
  const dictation: IDeckSubsDictation = { page: null, said: '', onMic: () => openPanel(DECK_TAB.notes) };

  const crumbs: Record<TDeckScreen, string> = {
    create: t('next.deck.bar.crumbCreate'),
    edit: current?.title ?? '',
    show: current?.title ?? '',
    rec: current?.title ?? '',
    done: t('next.deck.bar.crumbDone'),
    cut: t('next.deck.bar.crumbCut'),
    link: t('next.deck.bar.crumbLink', { n, total }),
  };
  const panelMode = edit && !embed ? panel : DECK_PANEL.off;
  const look = sel && slide ? (looks[`${slide.id}:${sel.tpl}`] ?? {}) : {};
  const esOpen = phone && edit && sheet !== null && shownSheet.state === PRESENCE.open;
  const mdock = phone && edit && panel === DECK_PANEL.off && sheet === null;
  const onShare = access ? () => access.onOpen() : undefined;

  return (
    <div
      ref={(el) => {
        rootRef.current = el;
        themeRef.current = el;
      }}
      className="hx-deck"
      data-screen={screen}
      data-panel={panelMode}
      data-pick={picking ? '1' : '0'}
      data-full={screen === DECK_SCREEN.link && lfull ? '1' : '0'}
      data-drag={drag !== null ? '1' : '0'}
      data-grip={grip ? '1' : undefined}
      data-lmode={screen === DECK_SCREEN.link ? lmode : DECK_OPENS.slides}
      data-es={esOpen ? '1' : '0'}
      data-sheet={esOpen ? sheet : undefined}
      data-embed={embed ? '1' : '0'}
      data-paused="0"
    >
      <DeckBar
        screen={screen}
        title={title}
        crumb={crumbs[screen]}
        onBack={back}
        onPanel={() => setPanel((now) => (now === DECK_PANEL.off ? DECK_PANEL.dock : DECK_PANEL.off))}
        panelOn={panel !== DECK_PANEL.off}
        onComment={startPick}
        onStyle={() => togglePop(POP.style)}
        styleOn={pop === POP.style}
        onShow={() => setScreen(DECK_SCREEN.show)}
        onRec={() => onKey(DECK_KEY.rec)}
        onShare={onShare}
        shareOn={false}
        onMore={() => togglePop(POP.menu)}
        moreOn={pop === POP.menu}
        lmode={lmode}
        onLmode={(m) => {
          setLmode(m);
          if (m === DECK_OPENS.video) setLfull(false);
        }}
        onFull={() => onKey(DECK_KEY.full)}
        onVideoLink={() => onShare?.()}
        onDownloadMp4={() => runExport('mp4')}
      />

      {edit && !embed && (
        <DeckPanel
          mode={panel}
          tab={tab}
          onMode={setPanel}
          onTab={setTab}
          stage={stage?.chat ?? null}
          slideIndex={index}
          onGo={go}
          ctx={ctx}
          phone={phone}
        />
      )}

      <DeckStrip
        boards={boards}
        index={index}
        onGo={go}
        thumb={(board) => thumbPath(machine, id, board, (deck?.rev ?? 0) + edits)}
        onAdd={stage?.ask ? () => ask(t('next.deck.strip.addAsk', { n })) : undefined}
      />

      <DeckStage
        src={src}
        w={w}
        h={h}
        n={n}
        frameRef={frameRef}
        onLoad={tellMode}
        error={props.slotError}
        onReload={props.onReload}
        overlay={
          <>
            {edit && !picking && (
              <DeckOverlay
                hover={hover}
                drag={drag}
                w={w}
                h={h}
                onDrag={(d) => {
                  setGrip(true);
                  setDrag(d);
                  bridge.post({ type: 'tk:deck-move', tpl: d.tpl, x: d.x, y: d.y });
                }}
                onDrop={(d) => {
                  setGrip(false);
                  setDrag(null);
                  setHover(null);
                  patch({ op: 'move', tpl: d.tpl, x: d.x, y: d.y });
                }}
                onHot={(on) => {
                  hot.current = on;
                  if (!on && lostHover.current && drag === null) setHover(null);
                }}
                onReset={(tpl) => {
                  bridge.post({ type: 'tk:deck-move', tpl, x: 0, y: 0 });
                  setHover(null);
                  patch({ op: 'reset', tpl });
                }}
              />
            )}
            {edit && sel && !picking && drag === null && !phone && (
              <DeckToolbar
                sel={sel}
                look={look}
                onStyle={styleBlock}
                onShorter={shorter}
                askLabel={embed ? t('next.deck.toolbar.toChat') : t('next.deck.toolbar.ask')}
                onAsk={askAgent}
                onHold={() => {
                  heldAt.current = Date.now();
                }}
              />
            )}
          </>
        }
        below={
          <>
            {edit && subsOn && (
              <DeckNotesLine
                slide={slide}
                n={n}
                phone={phone}
                dictation={dictation}
                onSave={saveNotes}
                onAll={() => openPanel(DECK_TAB.notes)}
                onSheet={() => {
                  setSel(null);
                  setSheet(DECK_SHEET.notes);
                }}
              />
            )}
            {edit && deck === null && deckError !== null && (
              <div className="hx-deck-subs__failed" role="alert">
                {t('next.deck.stage.deckFailed')}
                <small>{deckError}</small>
              </div>
            )}
            {(edit || screen === DECK_SCREEN.link) && (
              <DeckPager
                n={n}
                total={total}
                onPrev={() => step(-1)}
                onNext={() => step(1)}
                notes={edit ? { on: subsOn, onToggle: () => setSubsOn(!subsOn) } : undefined}
              />
            )}
          </>
        }
      />

      {shownPop.value === POP.style && (
        <DeckStyle
          state={shownPop.state}
          settings={deck?.settings ?? null}
          onSettings={saveSettings}
          layout={slide ? (layouts[slide.id] ?? null) : null}
          onLayout={pickLayout}
        />
      )}
      {shownPop.value === POP.menu && (
        <DeckMenu
          state={shownPop.state}
          deck={deck}
          edit={edit}
          onExport={runExport}
          onGuest={() => {
            setPop(null);
            setLmode(DECK_OPENS.slides);
            setScreen(DECK_SCREEN.link);
          }}
          onPanel={() => {
            setPop(null);
            setPanel((now) => (now === DECK_PANEL.off ? DECK_PANEL.dock : DECK_PANEL.off));
          }}
          onStyle={() => setPop(POP.style)}
          onShare={
            onShare &&
            (() => {
              setPop(null);
              onShare();
            })
          }
        />
      )}

      {mdock && (
        <DeckMdock onAsk={askAgent} onComments={() => openPanel(DECK_TAB.comments)} count={openComments} />
      )}

      {phone && edit && shownSheet.value === DECK_SHEET.edit && sel && (
        <EditSheet
          state={shownSheet.state}
          machine={machine}
          n={n}
          sel={sel}
          look={look}
          onStyle={styleBlock}
          onShorter={shorter}
          onDone={() => {
            setSheet(null);
            setSel(null);
          }}
          onAsk={
            stage?.ask
              ? (words) => {
                  stage.context?.({ label: ctxLabel, text: sel.label });
                  ask(words);
                }
              : undefined
          }
        />
      )}
      {phone && edit && shownSheet.value === DECK_SHEET.notes && (
        <NotesSheetSlot state={shownSheet.state} onDone={() => setSheet(null)} />
      )}

      <DeckToast />
    </div>
  );
};

export default DeckView;
