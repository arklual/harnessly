// The chat's folder (.hx-disk): crumbs from the folder's root, folders first, then files; a text file opens in place
// in the editor the binding hands over, the crumbs lead back. What cannot be shown (a picture, a binary) says why.
// Any entry is saved from its row, the folder on screen as one zip, and several picked entries as one zip (HRN-679).
// «Машина» is the same list over the whole workspace (what «Диск» was): absolute paths, crumbs up to the place the
// folder lies in, and above them the places themselves. Files are sent into the folder on screen, picked or dropped.
import {
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import Segmented from '@/next/ui/segmented';
import { KEY_SCOPE } from '@/next/features/keys/commands';
import { useKeyHint } from '@/next/features/keys/keys-help';
import { useKeys } from '@/next/features/keys/use-keys';
import QuickOpen from '@/next/features/pane/quick-open';
import { toast } from '@/next/ui/toast';
import Icon from '@/next/ui/icon';
import type { DirListing, FileContent } from '@/next/protocol/v2';
import { t } from '@/next/i18n';
import LoadFailed from '@/next/ui/load-failed';
import Swap from '@/next/ui/swap';
import { usePresence } from '@/next/ui/presence';
import { Button } from '@/next/ui/button';

export interface IFilesViewProps {
  root: string;
  /** The folder or file on screen, relative to the root ('' is the root). */
  path: string;
  /** null while it loads. */
  listing: DirListing | null;
  file: FileContent | null;
  /** The editor of the file; null while there is no file. */
  editor: ReactNode;
  error: string | null;
  /** What the tab is on, for what it says when that did not open. */
  opening: 'file' | 'folder';
  /** Reads the folder or the file again. */
  onRetry: () => void;
  onOpen: (path: string, kind: 'file' | 'directory') => void;
  /** Saves these paths: one file as it is, a folder or several as one zip. */
  onDownload: (paths: readonly string[]) => void;
  /** Two picked files, one against the other. */
  onCompare?: (a: string, b: string) => void;
  /** The open file's own controls (download, «…», «Сохранить»): on the right of the crumbs, one row. */
  tools?: ReactNode;
  /** The place for the editor's switch of the view (page and code, tree and code), before `tools`. */
  onModeSlot?: (el: HTMLElement | null) => void;
  /** «…» of an entry, around the button that opens it. */
  menuOf?: (path: string, kind: 'file' | 'directory', trigger: ReactElement) => ReactNode;
  /** The folder on screen takes files and new folders; null where it does not (outside the workspace's places). */
  take?: IFolderTake | null;
  /** What goes under the list: the files being sent. */
  below?: ReactNode;
  /** «Перейти к файлу» (⌘P): the files matching a query, as paths `onOpen` takes. */
  find?: (query: string, signal: AbortSignal) => Promise<readonly string[]>;
}

export interface IFolderTake {
  /** Files picked in the browser's dialog (a folder's carry their folders). */
  fromInput: (files: ArrayLike<File>) => void;
  /** Files and folders dropped on the list; fails when the browser could not read them. */
  fromDrop: (items: DataTransferItemList) => Promise<void>;
  /** Answers why the folder was not made; null when it was. */
  makeFolder: (name: string) => Promise<string | null>;
}

/** The list of the workspace's places: the top of «Машина». */
export const MACHINE = '/';
const SCOPE = { project: 'project', machine: 'machine' } as const;
type TScope = (typeof SCOPE)[keyof typeof SCOPE];
const FOLDER_INPUT = { webkitdirectory: '', directory: '' } as Record<string, string>;

const EXIT_MS = 180;
/** A finger held this long on a row picks it (the phone's way into picking several). */
const HOLD_MS = 450;
/** A finger that moved this far is scrolling, not holding. */
const HOLD_SLOP = 8;

const nameOf = (path: string) => path.split('/').filter(Boolean).pop() ?? path;
const trimmed = (dir: string) => dir.replace(/\/+$/, '') || MACHINE;

/** The steps under a base: `a/b` of `base` is base/a, base/a/b. */
const stepsOf = (rel: string, join: (sub: string) => string) => {
  const parts = rel.split('/').filter(Boolean);
  return parts.map((name, i) => ({ name, path: join(parts.slice(0, i + 1).join('/')) }));
};

/** A path of the machine: «Машина», the place it lies in, the folders under that place. A file opened by itself shows
 *  its folder and its name, a folder still loading its whole path in one step. */
const machineCrumbs = (path: string, top: string | undefined, file: boolean) => {
  const head = { name: t('next.files.machine'), path: MACHINE };
  if (path === MACHINE) return [head];
  if (top && (path === top || path.startsWith(`${top}/`)))
    return [head, { name: top, path: top }, ...stepsOf(path.slice(top.length), (sub) => `${top}/${sub}`)];
  if (file) {
    const dir = path.slice(0, path.lastIndexOf('/')) || MACHINE;
    return [head, { name: dir, path: dir }, { name: nameOf(path), path }];
  }
  return [head, { name: path, path }];
};

const FilesView = ({
  root,
  path,
  listing,
  file,
  editor,
  error,
  opening,
  onRetry,
  onOpen,
  onDownload,
  onCompare,
  tools,
  onModeSlot,
  menuOf,
  take = null,
  below,
  find,
}: IFilesViewProps) => {
  const [quick, setQuick] = useState(false);
  useKeys(
    KEY_SCOPE.files,
    { 'files.quickOpen': find ? () => setQuick(true) : undefined },
    find !== undefined,
  );
  const quickKey = useKeyHint('files.quickOpen');
  const quickButton = find && (
    <button
      type="button"
      className="hx-head-btn hx-tipped"
      aria-label={t('next.files.quickOpen')}
      aria-expanded={quick}
      onClick={() => setQuick(true)}
    >
      <Icon name="search" size="sm" />
      <span className="hx-tip" data-pos="below" data-align="end">
        {t('next.files.quickOpen')}
        {quickKey && <kbd>{quickKey}</kbd>}
      </span>
    </button>
  );
  const home = trimmed(root);
  const scope: TScope = path.startsWith('/') ? SCOPE.machine : SCOPE.project;
  const crumbs =
    scope === SCOPE.machine
      ? machineCrumbs(path, listing?.root, opening === 'file')
      : [{ name: nameOf(home), path: '' }, ...stepsOf(path, (sub) => sub)];
  // The same folder in the other scope: the chat's folder seen from the machine, or back to it.
  const rescope = (to: TScope) => {
    if (to === scope) return;
    if (to === SCOPE.machine) onOpen(path === '' ? home : `${home}/${path}`, 'directory');
    else onOpen(path.startsWith(`${home}/`) ? path.slice(home.length + 1) : '', 'directory');
  };
  // The picked entries of the folder on screen; null outside the picking mode. Another folder starts it over.
  const [picked, setPicked] = useState<{ at: string; paths: ReadonlySet<string> } | null>(null);
  const picking = picked !== null && picked.at === path ? picked.paths : null;
  const bar = usePresence(picking, EXIT_MS);
  const folder = error === null && file === null && opening === 'folder';
  const toggle = (entry: string) =>
    setPicked((now) => {
      const next = new Set(now?.at === path ? now.paths : []);
      if (!next.delete(entry)) next.add(entry);
      return { at: path, paths: next };
    });
  // A held finger starts picking with that row; the click the finger then makes is the hold's, not an open.
  const hold = useRef<{ timer: number; x: number; y: number } | null>(null);
  const held = useRef(false);
  const release = () => {
    if (hold.current) window.clearTimeout(hold.current.timer);
    hold.current = null;
  };
  const press = (entry: string) => (event: PointerEvent) => {
    if (event.pointerType !== 'touch' || picking) return;
    release();
    held.current = false;
    hold.current = {
      x: event.clientX,
      y: event.clientY,
      timer: window.setTimeout(() => {
        hold.current = null;
        held.current = true;
        navigator.vibrate?.(10);
        setPicked({ at: path, paths: new Set([entry]) });
      }, HOLD_MS),
    };
  };
  const drift = (event: PointerEvent) => {
    const at = hold.current;
    if (at && Math.hypot(event.clientX - at.x, event.clientY - at.y) > HOLD_SLOP) release();
  };
  // A new folder's name, typed in a row over the list; null while none is being made.
  const [naming, setNaming] = useState<{ name: string; failure: string | null; busy: boolean } | null>(null);
  const makeFolder = async (event?: FormEvent) => {
    event?.preventDefault();
    const name = naming?.name.trim() ?? '';
    if (!take || !naming || naming.busy || name === '') return;
    setNaming({ ...naming, busy: true, failure: null });
    const failure = await take.makeFolder(name);
    if (failure === null) {
      setNaming(null);
      onRetry();
    } else setNaming((now) => now && { ...now, busy: false, failure });
  };
  const filesInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const sendPicked = (event: ChangeEvent<HTMLInputElement>) => {
    take?.fromInput(event.target.files ?? []);
    event.target.value = '';
  };
  const [dropping, setDropping] = useState(false);
  const carriesFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');
  const dropTo = take
    ? {
        onDragOver: (event: DragEvent) => {
          if (!carriesFiles(event)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          setDropping(true);
        },
        onDragLeave: (event: DragEvent) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
        },
        onDrop: (event: DragEvent) => {
          if (!carriesFiles(event)) return;
          event.preventDefault();
          setDropping(false);
          take
            .fromDrop(event.dataTransfer.items)
            .catch(() => toast(t('next.files.dropFailed'), { tone: 'error' }));
        },
      }
    : {};
  const pickedList = [...(picking ?? [])];
  const kindOf = (p: string) => listing?.entries.find((e) => e.path === p)?.kind;
  const pair = pickedList.length === 2 && pickedList.every((p) => kindOf(p) === 'file') ? pickedList : null;
  return (
    <div className="hx-tv" data-tool="disk" data-file={file !== null || undefined}>
      <div className="hx-disk">
        <div className="hx-disk__head">
          <div className="hx-disk__crumbs">
            {crumbs.map((c, i) => (
              <span key={c.path} className="hx-disk__step">
                <button
                  type="button"
                  className="hx-disk__crumb"
                  aria-current={i === crumbs.length - 1}
                  onClick={() => onOpen(c.path, 'directory')}
                >
                  {c.name}
                </button>
                {i < crumbs.length - 1 && <Icon name="chevron-right" size="sm" />}
              </span>
            ))}
          </div>
          {error === null && file !== null && (
            <div className="hx-disk__tools">
              <span className="hx-disk__mode" ref={onModeSlot} />
              {quickButton}
              {tools}
            </div>
          )}
          {folder && (
            <div className="hx-disk__tools">
              <Segmented
                label={t('next.files.scope')}
                value={scope}
                options={[
                  { value: SCOPE.project, label: t('next.files.project') },
                  { value: SCOPE.machine, label: t('next.files.machine') },
                ]}
                onChange={rescope}
              />
              {quickButton}
              {take && (
                <>
                  <button
                    type="button"
                    className="hx-head-btn hx-tipped"
                    aria-label={t('next.files.newFolder')}
                    onClick={() => setNaming({ name: '', failure: null, busy: false })}
                  >
                    <Icon name="folder-plus" size="sm" />
                    <span className="hx-tip" data-pos="below" data-align="end">
                      {t('next.files.newFolder')}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="hx-head-btn hx-tipped"
                    aria-label={t('next.files.upload')}
                    onClick={() => filesInput.current?.click()}
                  >
                    <Icon name="upload" size="sm" />
                    <span className="hx-tip" data-pos="below" data-align="end">
                      {t('next.files.uploadHint')}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="hx-head-btn hx-tipped"
                    aria-label={t('next.files.uploadFolder')}
                    onClick={() => folderInput.current?.click()}
                  >
                    <Icon name="folder-input" size="sm" />
                    <span className="hx-tip" data-pos="below" data-align="end">
                      {t('next.files.uploadFolder')}
                    </span>
                  </button>
                  <input ref={filesInput} type="file" multiple hidden onChange={sendPicked} />
                  <input
                    ref={folderInput}
                    type="file"
                    multiple
                    hidden
                    {...FOLDER_INPUT}
                    onChange={sendPicked}
                  />
                </>
              )}
            </div>
          )}
          {folder && path !== MACHINE && listing !== null && listing.entries.length > 0 && (
            <div className="hx-disk__tools">
              <button
                type="button"
                className="hx-head-btn hx-tipped"
                aria-label={t('next.files.pick')}
                aria-pressed={picking !== null}
                onClick={() => setPicked(picking ? null : { at: path, paths: new Set() })}
              >
                <Icon name="list-checks" size="sm" />
                <span className="hx-tip" data-pos="below" data-align="end">
                  {t('next.files.pick')}
                </span>
              </button>
              <button
                type="button"
                className="hx-head-btn hx-tipped"
                aria-label={t('next.files.downloadFolder')}
                onClick={() => onDownload([path])}
              >
                <Icon name="download" size="sm" />
                <span className="hx-tip" data-pos="below" data-align="end">
                  {t('next.files.downloadFolder')}
                </span>
              </button>
            </div>
          )}
        </div>
        {quick && find && (
          <QuickOpen
            find={find}
            onClose={() => setQuick(false)}
            onOpen={(found) => {
              setQuick(false);
              onOpen(found, 'file');
            }}
          />
        )}
        {error !== null && (
          <LoadFailed
            title={t(opening === 'file' ? 'next.load.file' : 'next.load.files')}
            reason={error}
            onRetry={onRetry}
          />
        )}
        {error === null && file !== null && editor}
        {error === null && file === null && (
          <div
            className="hx-disk__list"
            data-picking={picking !== null || undefined}
            data-drop={dropping || undefined}
            {...dropTo}
            role={listing === null ? 'status' : undefined}
            aria-label={listing === null ? t('next.files.loading') : undefined}
          >
            <Swap
              ready={listing !== null}
              skeleton={
                <>
                  <span className="hx-sk hx-plan__sk" />
                  <span className="hx-sk hx-plan__sk" />
                </>
              }
            >
              {naming && (
                <form className="hx-disk__new" onSubmit={makeFolder}>
                  <Icon name="folder" size="sm" />
                  <input
                    className="hx-disk__name"
                    autoFocus
                    value={naming.name}
                    placeholder={t('next.files.newFolderName')}
                    aria-label={t('next.files.newFolderName')}
                    aria-invalid={naming.failure !== null || undefined}
                    disabled={naming.busy}
                    onChange={(e) => setNaming({ ...naming, name: e.target.value, failure: null })}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setNaming(null);
                    }}
                  />
                  <Button size="sm" variant="ghost" onClick={() => setNaming(null)}>
                    {t('next.files.pickCancel')}
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={naming.busy || naming.name.trim() === ''}
                    onClick={() => void makeFolder()}
                  >
                    {t('next.files.newFolderMake')}
                  </Button>
                  {naming.failure && (
                    <span className="hx-disk__fail" role="alert">
                      {naming.failure}
                    </span>
                  )}
                </form>
              )}
              {listing?.entries.map((entry) => {
                const on = picking?.has(entry.path) ?? false;
                return (
                  <div key={entry.path} className="hx-disk__item">
                    <button
                      type="button"
                      className="hx-tv__row"
                      role={picking ? 'checkbox' : undefined}
                      aria-checked={picking ? on : undefined}
                      onPointerDown={press(entry.path)}
                      onPointerMove={drift}
                      onPointerUp={release}
                      onPointerCancel={release}
                      onContextMenu={(event) => {
                        if (held.current || hold.current) event.preventDefault();
                      }}
                      onClick={() => {
                        if (held.current) {
                          held.current = false;
                          return;
                        }
                        if (picking) toggle(entry.path);
                        else onOpen(entry.path, entry.kind);
                      }}
                    >
                      {picking && (
                        <span className="hx-disk__check" data-on={on || undefined} aria-hidden="true">
                          <Icon name="check" size="sm" />
                        </span>
                      )}
                      <Icon name={entry.kind === 'directory' ? 'folder' : 'file-text'} size="sm" />
                      <span className="hx-tv__main">
                        <span className="hx-tv__name">{entry.name}</span>
                      </span>
                    </button>
                    {!picking && (
                      <span className="hx-disk__acts">
                        <button
                          type="button"
                          className="hx-head-btn"
                          aria-label={t(
                            entry.kind === 'directory' ? 'next.files.downloadZip' : 'next.files.download',
                            { name: entry.name },
                          )}
                          title={t(
                            entry.kind === 'directory'
                              ? 'next.files.downloadZipHint'
                              : 'next.files.downloadHint',
                          )}
                          onClick={() => onDownload([entry.path])}
                        >
                          <Icon name="download" size="sm" />
                        </button>
                        {menuOf?.(
                          entry.path,
                          entry.kind,
                          <button
                            type="button"
                            className="hx-head-btn"
                            aria-label={t('next.fileMenu.of', { name: entry.name })}
                          >
                            <Icon name="ellipsis" size="sm" />
                          </button>,
                        )}
                      </span>
                    )}
                  </div>
                );
              })}
              {listing?.entries.length === 0 && (
                <div className="hx-tv__empty">{t(take ? 'next.files.emptyDrop' : 'next.files.empty')}</div>
              )}
              {listing?.truncated && <div className="hx-tv__note">{t('next.files.truncated')}</div>}
            </Swap>
          </div>
        )}
        {below}
        {bar.value && (
          <div
            className="hx-disk__bar"
            data-state={bar.state}
            role="toolbar"
            aria-label={t('next.files.pick')}
          >
            <span className="hx-disk__count">
              {bar.value.size === 0
                ? t('next.files.pickHint')
                : t('next.files.picked', { n: bar.value.size })}
            </span>
            <span className="hx-spacer" />
            <Button size="sm" variant="ghost" onClick={() => setPicked(null)}>
              {t('next.files.pickCancel')}
            </Button>
            {onCompare && pair && (
              <Button
                size="sm"
                icon="git-compare"
                onClick={() => {
                  onCompare(pair[0], pair[1]);
                  setPicked(null);
                }}
              >
                {t('next.files.compare')}
              </Button>
            )}
            <Button
              size="sm"
              variant="primary"
              icon="download"
              disabled={pickedList.length === 0}
              onClick={() => {
                onDownload(pickedList);
                setPicked(null);
              }}
            >
              {t('next.files.downloadPicked')}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};

export default FilesView;
