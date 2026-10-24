// Designly as a tab of the right pane: the library of designs (the same screen as the page's) and, once one is picked,
// its board in a preview slot beside the chat — a design to work with while the conversation goes on. «Развернуть»
// takes the design to its own page, which is the only way out of the chat.
import { useEffect, useState } from 'react';
import DesignlyView from '@/next/bindings/designly';
import Icon from '@/next/ui/icon';
import LoadFailed, { LOAD_FAILED_SIZE } from '@/next/ui/load-failed';
import { boardHref, fetchLibrary, type IDesign } from '@/next/features/designly/api';
import { openPreview } from '@/next/core/net/preview';
import { useLinkRestored } from '@/next/stores/connection';
import type { ConvId, MachineId } from '@/next/protocol/v2';
import { goTo, ROUTE } from '@/next/routes/routes';
import { t } from '@/next/i18n';

/** Browser tabs take slots 1–6 for ports; the pane's designs have this one (the page's own are 1 and 2). */
const DESIGN_SLOT = 4;

interface IDesignPageProps {
  machine: MachineId;
  id: string;
  /** The chat whose pane this is: «Развернуть» opens the design with this chat in its column. */
  conv: ConvId;
  onBack: () => void;
}

/** One design: its pages as a row, the open page in the slot's frame. */
const DesignPage = ({ machine, id, conv, onBack }: IDesignPageProps) => {
  const [loaded, setLoaded] = useState<{ design: IDesign; port: number } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [board, setBoard] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [frame, setFrame] = useState<{ key: string; src: string | null; error: string | null } | null>(null);
  const restored = useLinkRestored(machine);

  useEffect(() => {
    const abort = new AbortController();
    fetchLibrary(machine, abort.signal).then(
      (library) => {
        const design = library.designs.find((d) => d.id === id);
        if (!design) {
          onBack();
          return;
        }
        setLoaded({ design, port: library.port });
        setLoadError(null);
      },
      (failure: Error) => {
        if (!abort.signal.aborted) setLoadError(failure.message);
      },
    );
    return () => abort.abort();
    // onBack is the pane's; a new one each render must not read the library again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machine, id, attempt, restored]);

  const boards = loaded?.design.boards ?? [];
  const path = board ?? boards[0]?.path ?? null;
  const key = `${path}|${reloadKey}`;

  useEffect(() => {
    if (!loaded || path === null) return;
    let live = true;
    const asked = `${path}|${reloadKey}`;
    openPreview(machine, { kind: 'port', port: loaded.port }, DESIGN_SLOT, boardHref(id, path)).then(
      (opened) => live && setFrame({ key: asked, src: opened.enterUrl, error: null }),
      (failure: Error) => live && setFrame({ key: asked, src: null, error: failure.message }),
    );
    return () => {
      live = false;
    };
  }, [machine, id, loaded, path, reloadKey]);

  const shown = frame?.key === key ? frame : null;
  const title = loaded?.design.title ?? '';
  return (
    <div className="hx-tv hx-dlpane" data-tool="designly">
      <div className="hx-tbrowser">
        <div className="hx-tbrowser__bar">
          <button
            type="button"
            className="hx-head-btn"
            aria-label={t('next.pane.designBack')}
            onClick={onBack}
          >
            <Icon name="arrow-left" size="sm" />
          </button>
          <span className="hx-dlpane__title">{title}</span>
          <button
            type="button"
            className="hx-head-btn"
            aria-label={t('next.site.reload')}
            onClick={() => setReloadKey((n) => n + 1)}
          >
            <Icon name="rotate-cw" size="sm" />
          </button>
          <button
            type="button"
            className="hx-head-btn"
            aria-label={t('next.pane.designExpand')}
            onClick={() => goTo({ kind: ROUTE.site, id, chat: conv })}
          >
            <Icon name="maximize-2" size="sm" />
          </button>
        </div>
        {boards.length > 1 && (
          <div className="hx-dlpane__pages">
            {boards.map((b) => (
              <button
                key={b.path}
                type="button"
                className="hx-tv__btn"
                data-on={b.path === path}
                onClick={() => setBoard(b.path)}
              >
                {b.title || b.path}
              </button>
            ))}
          </div>
        )}
        {loadError !== null && loaded === null && (
          <LoadFailed
            title={t('next.load.page')}
            reason={loadError}
            onRetry={() => {
              setLoadError(null);
              setAttempt((n) => n + 1);
            }}
          />
        )}
        {loaded !== null && boards.length === 0 && (
          <div className="hx-tbrowser__note">{t('next.pane.designEmpty')}</div>
        )}
        {shown?.error && (
          <LoadFailed
            size={LOAD_FAILED_SIZE.inline}
            title={t('next.load.page')}
            reason={shown.error}
            onRetry={() => setReloadKey((n) => n + 1)}
          />
        )}
        {shown?.src && (
          <iframe
            key={reloadKey}
            className="hx-tbrowser__frame"
            src={shown.src}
            title={title}
            allow="clipboard-write"
          />
        )}
      </div>
    </div>
  );
};

export interface IDesignlyPaneProps {
  machine: MachineId;
  /** The chat the pane is beside. */
  conv: ConvId;
  /** The design on screen; null: the library. */
  design: string | null;
  onOpen: (id: string | null) => void;
}

const DesignlyPane = ({ machine, conv, design, onOpen }: IDesignlyPaneProps) =>
  design === null ? (
    <DesignlyView machine={machine} onOpen={onOpen} />
  ) : (
    <DesignPage machine={machine} id={design} conv={conv} onBack={() => onOpen(null)} />
  );

export default DesignlyPane;
