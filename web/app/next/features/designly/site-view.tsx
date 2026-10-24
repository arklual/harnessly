// An open design as the design draws it (.hx-site): a browser with the design's pages in tabs, its bar — history,
// the address with the pages, the device and size, more — and the page itself in the chosen viewport, in a case when
// the device has one. The page is the board on the machine's library server, opened in a preview slot of its own.
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import {
  DEVICES,
  deviceOf,
  padBottomOf,
  viewportOf,
  viewportVars,
  VP_KIND,
  type ISize,
} from '@/next/features/designly/devices';
import { SiteModes, type TSiteMode } from '@/next/features/designly/site-chat';
import { dragViewport, type IFloat, type TDock } from '@/next/features/designly/site-drag';
import { readBridgeMessage, type IPicked } from '@/next/features/designly/page-bridge';
import Icon from '@/next/ui/icon';
import { usePhone } from '@/next/ui/use-media';
import { useHScroll } from '@/next/ui/use-h-scroll';
import { usePresence } from '@/next/ui/presence';
import { t } from '@/next/i18n';
import '@/next/styles/designly.css';
import '@/next/styles/vendor-devices.css';
import '@/next/styles/site.css';

const POP_MS = 200;
const TAB_OUT_MS = 200;

export interface ISitePage {
  /** The board's path in the project, the page's key. */
  path: string;
  name: string;
}

export interface ISiteTab {
  id: string;
  /** The page on screen in this tab and its history. */
  hist: readonly string[];
  hi: number;
}

export interface ISiteViewProps {
  title: string;
  pages: readonly ISitePage[];
  tabs: readonly ISiteTab[];
  tab: string;
  /** The board's address for the frame; null while the slot opens. */
  src: string | null;
  /** The slot did not open: why. */
  error: string | null;
  /** Bumped by a reload: the frame loads again. */
  reloadKey: number;
  onPickTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onNewTab: (path: string) => void;
  onNavigate: (path: string) => void;
  onHistory: (step: -1 | 1) => void;
  onReload: (hard: boolean) => void;
  onOpenOutside: () => void;
  onCopyLink: () => void;
  onRetry: () => void;
  onOpenDrawer: () => void;
  onToggleMax: () => void;
  maxed: boolean;
  /** The chat beside the site and the field over it; without it the design is only looked at. */
  stage?: ISiteStage;
}

export interface ISiteStage {
  mode: TSiteMode;
  /** The section's size goes with it: the first window of «Окно» is placed by it. */
  onMode: (mode: TSiteMode, section: { width: number; height: number }) => void;
  /** The island is folded into its pill. */
  min: boolean;
  run: 'idle' | 'run' | 'done';
  float: IFloat | null;
  /** The side of the docked chat, and its width. */
  dock: TDock;
  chatW: number;
  chat: ReactNode;
  island: ReactNode;
  /** Over the page: the note at a picked block, the bar of the edits. */
  overlay: ReactNode;
  /** On the page, in its viewport's pixels: the pins of the notes. */
  pins: ReactNode;
  /** A click on the page picks a block (through the slot's bridge) instead of acting on it. */
  pick: boolean;
  /** `at` is the block's bottom-left corner in the section's pixels, where its note opens. */
  onPicked: (picked: IPicked, at: { x: number; y: number; right: boolean }) => void;
  /** The page ended the pick itself: Esc in it, or it went to another address. */
  onPickEnd: () => void;
  /** The page on screen has the slot's bridge (it said hello), or a new page has not yet. */
  onBridge: (ready: boolean) => void;
  /** On a phone in «Чат»: the site is opened over the chat. */
  sview: boolean;
  onSview: (open: boolean) => void;
}

const POP = { pages: 'pages', device: 'device', more: 'more', add: 'add' } as const;
type TPop = (typeof POP)[keyof typeof POP];

/** One popover at a time; it leaves with its own animation. */
const usePop = () => {
  const [pop, setPop] = useState<TPop | null>(null);
  const { value, state } = usePresence(pop, POP_MS);
  return {
    pop,
    shownPop: value,
    state,
    toggle: (id: TPop) => setPop((current) => (current === id ? null : id)),
    close: () => setPop(null),
  };
};

const useAreaSize = (ref: React.RefObject<HTMLElement | null>): ISize | null => {
  const [size, setSize] = useState<ISize | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return size;
};

const SiteView = ({
  title,
  pages,
  tabs,
  tab,
  src,
  error,
  reloadKey,
  onPickTab,
  onCloseTab,
  onNewTab,
  onNavigate,
  onHistory,
  onReload,
  onOpenOutside,
  onCopyLink,
  onRetry,
  onOpenDrawer,
  onToggleMax,
  maxed,
  stage,
}: ISiteViewProps) => {
  const pop = usePop();
  // A phone has one column: the chat docked to the right is stacked like the left one there.
  const phone = usePhone();
  const [deviceId, setDeviceId] = useState('fill');
  const [size, setSize] = useState<ISize | null>(null);
  const [rot, setRot] = useState(false);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [closing, setClosing] = useState<string | null>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  // The strip of tabs: faded where more is behind, and the current tab is brought into view.
  const tabsRef = useRef<HTMLDivElement>(null);
  useHScroll(tabsRef);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const anchorsRef = useRef<HTMLDivElement>(null);
  const area = useAreaSize(areaRef);

  const current = tabs.find((x) => x.id === tab) ?? tabs[0];
  const pagePath = current?.hist[current.hi] ?? null;
  const page = pages.find((p) => p.path === pagePath) ?? null;
  // The address reads the page and where it is; a site named by its own address shows it once.
  const addrName = page?.name ?? title;
  const addrPath = pagePath ? `${title}/${pagePath}` : title;
  const device = deviceOf(deviceId);
  const underField = stage?.mode === 'island' || stage?.mode === 'notes';
  const vp = area ? viewportOf(device, area, size, rot, padBottomOf(underField)) : null;

  // The viewport's sizes go to the CSS through custom properties on its element.
  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el || !vp) return;
    for (const [name, value] of Object.entries(viewportVars(vp, device))) el.style.setProperty(name, value);
  });

  // The chat's width goes to the CSS the same way.
  const chatW = stage?.chatW;
  useLayoutEffect(() => {
    if (chatW !== undefined) sectionRef.current?.style.setProperty('--site-chat', `${chatW}px`);
  }, [chatW]);

  // The window of «Окно» goes to the CSS through custom properties on the section.
  const float = stage?.float ?? null;
  useLayoutEffect(() => {
    const el = sectionRef.current;
    if (!el || !float) return;
    el.style.setProperty('--fx', `${float.x}px`);
    el.style.setProperty('--fy', `${float.y}px`);
    el.style.setProperty('--fw', `${float.w}px`);
    el.style.setProperty('--fh', `${float.h}px`);
  }, [float]);

  // The slot's bridge: the pick goes to the page while it is wanted (again after the page loads anew), its answers come
  // only from the slot's window and origin.
  const pick = stage?.pick ?? false;
  const latestStage = useRef(stage);
  useEffect(() => {
    latestStage.current = stage;
  });
  /** The slot's window and origin, or null while there is no page. */
  const slotOf = () => {
    const frame = frameRef.current;
    return frame && src !== null ? { frame, origin: new URL(src, window.location.href).origin } : null;
  };
  const arm = (on: boolean) => {
    const slot = slotOf();
    slot?.frame.contentWindow?.postMessage({ type: 'tk:pick', on }, slot.origin);
  };
  useEffect(() => {
    const slot = slotOf();
    if (!slot) return;
    const { frame, origin } = slot;
    latestStage.current?.onBridge(false);
    frame.contentWindow?.postMessage({ type: 'tk:ping' }, origin);
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow || event.origin !== origin) return;
      const message = readBridgeMessage(event.data);
      const now = latestStage.current;
      if (!message || !now) return;
      if (message.k === 'hello') {
        frame.contentWindow?.postMessage({ type: 'tk:pick', on: now.pick }, origin);
        now.onBridge(true);
      } else if (message.k === 'pick-off') now.onPickEnd();
      else {
        const box = frame.getBoundingClientRect();
        const home = sectionRef.current?.getBoundingClientRect();
        const k = frame.offsetWidth > 0 ? box.width / frame.offsetWidth : 1;
        const { rect } = message.picked;
        const x = box.left - (home?.left ?? 0) + rect.x * k;
        const y = box.top - (home?.top ?? 0) + (rect.y + rect.height) * k;
        const width = home?.width ?? 0;
        now.onPicked(message.picked, { x: Math.min(x, width - 24), y, right: x > width / 2 });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
    // slotOf reads the frame of this src; a new function each render must not listen again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, reloadKey]);
  useEffect(() => {
    arm(pick);
    // arm reads the frame of this src.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pick, src, reloadKey]);

  // Outside press and Esc close a popover.
  useEffect(() => {
    if (pop.pop === null) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target as Element;
      if (!target.closest('.hx-browser__anchor, .hx-browser__addr, .hx-tabs__add')) pop.close();
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') pop.close();
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  });

  const closeTab = (id: string) => {
    setClosing(id);
    window.setTimeout(() => {
      setClosing(null);
      onCloseTab(id);
    }, TAB_OUT_MS);
  };

  // A handle of the box of «Резина» writes the size on the elements while it is dragged; the state takes it on release.
  const gripViewport = (event: ReactPointerEvent<HTMLElement>, edge: 'e' | 's' | 'se') => {
    const el = areaRef.current;
    if (!el || !vp) return;
    dragViewport(event, el, {
      edge,
      size: { w: vp.vw, h: vp.vh },
      fit: vp.fit,
      onSize: (next) => {
        setDeviceId('fill');
        setRot(false);
        setSize(next);
      },
      restore: () => {
        el.dataset.dev = vp.kind;
        for (const [name, value] of Object.entries(viewportVars(vp, device)))
          el.style.setProperty(name, value);
        const label = el.closest('.hx-site')?.querySelector('.hx-browser__dev-size')?.firstChild;
        if (label) label.nodeValue = `${vp.vw} × ${vp.vh}`;
      },
    });
  };

  const applySize = () => {
    const root = anchorsRef.current;
    const w = Number.parseInt(root?.querySelector<HTMLInputElement>('[data-size="w"]')?.value ?? '', 10);
    const h = Number.parseInt(root?.querySelector<HTMLInputElement>('[data-size="h"]')?.value ?? '', 10);
    if (!(w >= 200 && h >= 200)) return;
    setDeviceId('fill');
    setRot(false);
    setSize({ w: Math.min(3840, w), h: Math.min(3840, h) });
  };
  const onSizeKey = (event: KeyboardEvent<HTMLInputElement>) => {
    const el = event.currentTarget;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const step = (event.shiftKey ? 10 : 1) * (event.key === 'ArrowUp' ? 1 : -1);
      el.value = String(Math.max(200, (Number.parseInt(el.value, 10) || 0) + step));
      applySize();
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      applySize();
    }
  };

  const frameKey = `${src}#${reloadKey}`;
  const loading = src !== null && loadedFor !== frameKey;
  const noBack = !current || current.hi <= 0;
  const noFwd = !current || current.hi >= current.hist.length - 1;
  const sizeText = vp ? `${vp.vw} × ${vp.vh}` : '';
  const zoomText = vp && vp.fit < 0.995 ? `${Math.round(vp.fit * 100)}%` : '';
  const framed = vp?.kind === VP_KIND.frame;
  const fillOn = device.id === 'fill';

  const pageName = (path: string) => pages.find((p) => p.path === path)?.name ?? path;

  return (
    <section
      className="hx-site"
      ref={sectionRef}
      data-mode={stage?.mode ?? 'island'}
      data-dock={phone ? 'left' : (stage?.dock ?? 'left')}
      data-min={stage?.min ?? false}
      data-run={stage?.run ?? 'idle'}
      data-pick={pick}
      data-sview={stage ? stage.sview && stage.mode === 'chat' : false}
    >
      {stage?.chat}
      <div className="hx-site__view">
        <div className="hx-browser">
          <div className="hx-strip">
            <button
              type="button"
              className="hx-head-btn hx-site__menu"
              aria-label={t('next.header.openMenu')}
              onClick={onOpenDrawer}
            >
              <Icon name="menu" />
            </button>
            {stage && (
              <button
                type="button"
                className="hx-tochat hx-site__back"
                aria-label={t('next.site.toChat')}
                onClick={() => stage.onSview(false)}
              >
                <Icon name="message-square" size="sm" />
                <span>{t('next.pane.chat')}</span>
              </button>
            )}
            <div className="hx-strip__tabs" ref={tabsRef} role="tablist" aria-label={t('next.site.tabs')}>
              {tabs.map((x) => {
                const on = x.id === current?.id;
                const path = x.hist[x.hi] ?? '';
                return (
                  <div
                    key={x.id}
                    className="hx-tab"
                    role="tab"
                    tabIndex={0}
                    aria-selected={on}
                    data-kind="page"
                    data-state={closing === x.id ? 'closing' : 'open'}
                    title={`${pageName(path)} — ${title}`}
                    onClick={(event) => {
                      if ((event.target as Element).closest('.hx-tab__x') || on) return;
                      pop.close();
                      onPickTab(x.id);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && event.target === event.currentTarget) onPickTab(x.id);
                    }}
                  >
                    <Icon name="app-window" size="sm" className="hx-tab__ic" />
                    <span className="hx-tab__name">{pageName(path)}</span>
                    {tabs.length > 1 && (
                      <button
                        type="button"
                        className="hx-tab__x"
                        aria-label={t('next.site.closeTab')}
                        onClick={(event) => {
                          event.stopPropagation();
                          closeTab(x.id);
                        }}
                      >
                        <Icon name="x" size="sm" />
                      </button>
                    )}
                  </div>
                );
              })}
              <div className="hx-browser__anchor hx-tabs__add-anchor">
                <button
                  type="button"
                  className="hx-head-btn hx-tipped hx-tabs__add"
                  aria-label={t('next.site.newTab')}
                  aria-expanded={pop.pop === POP.add}
                  onClick={() => pop.toggle(POP.add)}
                >
                  <Icon name="plus" />
                  <span className="hx-tip" data-pos="below">
                    {t('next.site.newTab')}
                  </span>
                </button>
                {pop.shownPop === POP.add && (
                  <div className="hx-site-menu hx-site-menu--start" data-state={pop.state} role="menu">
                    <div className="hx-dl-pop__label">{t('next.site.pages')}</div>
                    {pages.map((p) => (
                      <button
                        key={p.path}
                        type="button"
                        role="menuitem"
                        className="hx-option"
                        onClick={() => {
                          pop.close();
                          onNewTab(p.path);
                        }}
                      >
                        <span className="hx-option__text">
                          <span className="hx-option__name">{p.name}</span>
                          <span className="hx-option__desc">{p.path}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
            {stage && (
              <SiteModes
                mode={stage.mode}
                onMode={(mode) => {
                  const rect = sectionRef.current?.getBoundingClientRect();
                  stage.onMode(mode, { width: rect?.width ?? 0, height: rect?.height ?? 0 });
                }}
              />
            )}
            {stage && (
              <button
                type="button"
                className="hx-head-btn hx-site__swap"
                aria-label={stage.mode === 'chat' ? t('next.site.siteFull') : t('next.site.chatFull')}
                onClick={() => {
                  const rect = sectionRef.current?.getBoundingClientRect();
                  const size = { width: rect?.width ?? 0, height: rect?.height ?? 0 };
                  stage.onMode(stage.mode === 'chat' ? 'island' : 'chat', size);
                }}
              >
                <Icon name={stage.mode === 'chat' ? 'maximize-2' : 'message-square'} />
              </button>
            )}
            <button
              type="button"
              className="hx-head-btn hx-tipped hx-strip__max"
              aria-label={maxed ? t('next.site.showSide') : t('next.site.fullWidth')}
              onClick={onToggleMax}
            >
              <Icon name={maxed ? 'minimize-2' : 'maximize-2'} />
              <span className="hx-tip" data-pos="below" data-align="end">
                {maxed ? t('next.site.showSide') : t('next.site.fullWidth')}
              </span>
            </button>
          </div>

          <div className="hx-browser__bar" ref={anchorsRef}>
            <button
              type="button"
              className="hx-head-btn hx-tipped"
              aria-disabled={noBack}
              aria-label={t('next.site.back')}
              onClick={() => !noBack && onHistory(-1)}
            >
              <Icon name="arrow-left" />
              <span className="hx-tip" data-pos="below" data-align="start">
                {t('next.site.back')}
              </span>
            </button>
            <button
              type="button"
              className="hx-head-btn hx-tipped"
              aria-disabled={noFwd}
              aria-label={t('next.site.forward')}
              onClick={() => !noFwd && onHistory(1)}
            >
              <Icon name="arrow-right" />
              <span className="hx-tip" data-pos="below">
                {t('next.site.forward')}
              </span>
            </button>
            <button
              type="button"
              className="hx-head-btn hx-tipped hx-browser__reload"
              data-spin={loading}
              aria-label={t('next.site.reload')}
              onClick={() => onReload(false)}
            >
              <Icon name="rotate-cw" />
              <span className="hx-tip" data-pos="below">
                {t('next.site.reload')}
              </span>
            </button>
            <div className="hx-browser__addr">
              <button
                type="button"
                className="hx-browser__url"
                aria-expanded={pop.pop === POP.pages}
                aria-disabled={pages.length < 2}
                onClick={() => pages.length > 1 && pop.toggle(POP.pages)}
              >
                <span className="hx-browser__page-name">{addrName}</span>
                {addrPath !== addrName && <span className="hx-browser__path">{addrPath}</span>}
                <span className="hx-browser__load" data-on={loading} />
              </button>
              {pop.shownPop === POP.pages && (
                <div className="hx-site-menu hx-site-menu--center" data-state={pop.state} role="menu">
                  <div className="hx-dl-pop__label">{t('next.site.pages')}</div>
                  {pages.map((p) => (
                    <button
                      key={p.path}
                      type="button"
                      role="menuitem"
                      className="hx-option"
                      aria-selected={p.path === pagePath}
                      onClick={() => {
                        pop.close();
                        onNavigate(p.path);
                      }}
                    >
                      <span className="hx-option__text">
                        <span className="hx-option__name">{p.name}</span>
                        <span className="hx-option__desc">{p.path}</span>
                      </span>
                      <Icon name="check" size="sm" className="hx-option__check" />
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="hx-browser__anchor">
              <button
                type="button"
                className="hx-browser__dev hx-tipped"
                aria-expanded={pop.pop === POP.device}
                aria-label={t('next.site.device')}
                onClick={() => pop.toggle(POP.device)}
              >
                <Icon name={device.icon} size="sm" />
                <span className="hx-browser__dev-size">{sizeText}</span>
                <span className="hx-tip" data-pos="below">
                  {t('next.site.deviceTip')}
                </span>
              </button>
              {pop.shownPop === POP.device && (
                <div className="hx-site-menu hx-site-menu--end hx-devmenu" data-state={pop.state} role="menu">
                  <div className="hx-devsize" data-on={fillOn}>
                    <span className="hx-devsize__label">{t('next.site.size')}</span>
                    <input
                      key={`w${vp?.vw}`}
                      className="hx-devsize__in"
                      data-size="w"
                      inputMode="numeric"
                      defaultValue={vp?.vw}
                      aria-label={t('next.site.width')}
                      onKeyDown={onSizeKey}
                      onBlur={applySize}
                    />
                    <span className="hx-devsize__x">×</span>
                    <input
                      key={`h${vp?.vh}`}
                      className="hx-devsize__in"
                      data-size="h"
                      inputMode="numeric"
                      defaultValue={vp?.vh}
                      aria-label={t('next.site.height')}
                      onKeyDown={onSizeKey}
                      onBlur={applySize}
                    />
                    <span className="hx-devsize__zoom">{zoomText}</span>
                    <button
                      type="button"
                      className="hx-head-btn hx-tipped"
                      aria-label={t('next.site.rotate')}
                      onClick={() => {
                        if (fillOn) {
                          if (size) setSize({ w: size.h, h: size.w });
                          else if (vp) setSize({ w: vp.vh, h: vp.vw });
                        } else setRot((r) => !r);
                      }}
                    >
                      <Icon name="rotate-ccw" size="sm" />
                      <span className="hx-tip" data-align="end">
                        {t('next.site.rotate')}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="hx-head-btn hx-tipped"
                      aria-disabled={fillOn && !size}
                      aria-label={t('next.site.fit')}
                      onClick={() => {
                        setDeviceId('fill');
                        setSize(null);
                        setRot(false);
                      }}
                    >
                      <Icon name="maximize-2" size="sm" />
                      <span className="hx-tip" data-align="end">
                        {t('next.site.fit')}
                      </span>
                    </button>
                  </div>
                  {DEVICES.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      role="menuitemradio"
                      className="hx-option hx-devopt"
                      aria-selected={d.id === device.id}
                      onClick={() => {
                        pop.close();
                        setDeviceId(d.id);
                        setSize(null);
                        setRot(false);
                      }}
                    >
                      <Icon name="check" size="sm" className="hx-devopt__check" />
                      <span className="hx-devopt__name">{t(`next.site.devices.${d.id}`)}</span>
                      <span className="hx-devopt__meta">{t(`next.site.devicesMeta.${d.id}`)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="hx-browser__anchor">
              <button
                type="button"
                className="hx-head-btn hx-tipped"
                aria-expanded={pop.pop === POP.more}
                aria-label={t('next.site.more')}
                onClick={() => pop.toggle(POP.more)}
              >
                <Icon name="ellipsis" />
                <span className="hx-tip" data-pos="below" data-align="end">
                  {t('next.site.more')}
                </span>
              </button>
              {pop.shownPop === POP.more && (
                <div className="hx-site-menu hx-site-menu--end hx-more" data-state={pop.state} role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    className="hx-option hx-more__item"
                    onClick={() => {
                      pop.close();
                      onOpenOutside();
                    }}
                  >
                    <Icon name="external-link" size="sm" />
                    <span className="hx-more__label">{t('next.site.openOutside')}</span>
                  </button>
                  <div className="hx-more__sep" />
                  <button
                    type="button"
                    role="menuitem"
                    className="hx-option hx-more__item"
                    onClick={() => {
                      pop.close();
                      onReload(true);
                    }}
                  >
                    <Icon name="eraser" size="sm" />
                    <span className="hx-more__label">{t('next.site.hardReload')}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="hx-option hx-more__item"
                    onClick={() => {
                      pop.close();
                      onCopyLink();
                    }}
                  >
                    <Icon name="link" size="sm" />
                    <span className="hx-more__label">{t('next.site.copyLink')}</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="hx-browser__page" data-kind="page">
            <div
              ref={areaRef}
              className="hx-vparea"
              data-dev={vp?.kind ?? VP_KIND.fill}
              data-rot={vp?.rot ?? false}
            >
              {error !== null && (
                <div className="hx-dl__fail hx-site__fail" role="alert">
                  <span className="hx-dl__fail-icon">
                    <Icon name="wifi-off" />
                  </span>
                  <div className="hx-dl__fail-title">{t('next.site.failed')}</div>
                  <div className="hx-dl__fail-text">{error}</div>
                  <button type="button" className="hx-btn" data-size="sm" onClick={onRetry}>
                    <Icon name="rotate-cw" size="sm" />
                    {t('next.designly.retry')}
                  </button>
                </div>
              )}
              {error === null && (
                <div className="hx-vpbox">
                  <div className="hx-vpscale">
                    <div className={framed ? `device ${device.cls} ${device.color} hx-dev` : 'hx-bare'}>
                      <div className="device-frame">
                        <div className="device-screen hx-screen">
                          <div className="hx-vp">
                            <div className="hx-site__frame">
                              {src !== null && (
                                <iframe
                                  key={frameKey}
                                  ref={frameRef}
                                  className="hx-site__iframe"
                                  src={src}
                                  title={page?.name ?? title}
                                  onLoad={() => setLoadedFor(frameKey)}
                                />
                              )}
                            </div>
                            {stage && <div className="hx-site__pins">{stage.pins}</div>}
                          </div>
                        </div>
                      </div>
                      {framed && (
                        <>
                          <div className="device-stripe" />
                          <div className="device-header" />
                          <div className="device-sensors" />
                          <div className="device-btns" />
                          <div className="device-power" />
                          <div className="device-home" />
                        </>
                      )}
                    </div>
                  </div>
                  {(['e', 's', 'se'] as const).map((edge) => (
                    <span
                      key={edge}
                      className="hx-vpgrab"
                      data-edge={edge}
                      aria-hidden="true"
                      onPointerDown={(event) => gripViewport(event, edge)}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      {stage?.island}
      {stage?.overlay}
    </section>
  );
};

export default SiteView;
