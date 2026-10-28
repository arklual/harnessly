import { useCallback, useEffect, useRef, useState } from 'react';
import { Pencil, X } from 'lucide-react';
import { cx } from '@/components/agents/ui';
import { DocThreadsError, fetchDocSource, saveDocSource } from '@/lib/doc-threads-client';
import { findBlock, mdBlocks, replaceBlock } from '@/lib/doc-md-blocks';
import { t } from '@/lib/i18n';

/** Keep in step with the exit animation of `.td-card` in hl-docs.css. */
const EXIT_MS = 120;

export const EDIT_SCOPE = { block: 'block', all: 'all' } as const;
type TEditScope = (typeof EDIT_SCOPE)[keyof typeof EDIT_SCOPE];

const PHASE = { loading: 'loading', ready: 'ready', saving: 'saving', conflict: 'conflict' } as const;
type TPhase = (typeof PHASE)[keyof typeof PHASE];

interface IEditing {
  phase: TPhase;
  scope: TEditScope;
  /** The page text of the block asked for; null for the whole text. */
  shown: string | null;
  /** The whole source the edit was started on, its version and the edited part of it; null while it is being read. */
  source: { markdown: string; version: number; start: number; end: number } | null;
  draft: string;
  /** Asked for a block the source does not have as it is shown: the whole text is open instead. */
  missed: boolean;
  error: string | null;
}

const messageOf = (err: unknown, fallback: string): string =>
  err instanceof Error && err.message ? err.message : fallback;

export interface IDocEditor {
  editing: IEditing | null;
  leaving: boolean;
  /** Opens the editor on the block whose page text is `shown`, or on the whole text when it is null. */
  open: (shown: string | null) => void;
  cancel: () => void;
  setDraft: (draft: string) => void;
  save: () => void;
}

/**
 * Editing the Markdown of a document in place. The source is read fresh when the editor opens, a save is a new version
 * made on top of the version the edit started from: the gateway refuses it when somebody published in between, and the
 * person is told so. Nothing on the page changes until the gateway says the version is made.
 */
export const useDocEditor = (slug: string, onSaved: () => void, onStale: () => void): IDocEditor => {
  const [editing, setEditing] = useState<IEditing | null>(null);
  const [leaving, setLeaving] = useState(false);
  const token = useRef(0);
  const leavingRef = useRef(false);

  const close = useCallback(() => {
    if (leavingRef.current) return;
    token.current += 1;
    leavingRef.current = true;
    setLeaving(true);
    window.setTimeout(() => {
      leavingRef.current = false;
      setLeaving(false);
      setEditing(null);
    }, EXIT_MS);
  }, []);

  const open = useCallback(
    (shown: string | null) => {
      if (leavingRef.current) return;
      const mine = token.current + 1;
      token.current = mine;
      setEditing({
        phase: PHASE.loading,
        scope: shown ? EDIT_SCOPE.block : EDIT_SCOPE.all,
        shown,
        source: null,
        draft: '',
        missed: false,
        error: null,
      });
      fetchDocSource(slug).then(
        (source) => {
          if (token.current !== mine) return;
          if (!source.canEdit || source.markdown === null) {
            setEditing(
              (current) =>
                current && { ...current, phase: PHASE.conflict, error: t('docs.docEditor.unavailable') },
            );
            return;
          }
          const markdown = source.markdown;
          const block = shown ? findBlock(mdBlocks(markdown), shown) : null;
          const range = block ?? { start: 0, end: markdown.length };
          setEditing({
            phase: PHASE.ready,
            scope: block ? EDIT_SCOPE.block : EDIT_SCOPE.all,
            shown,
            source: { markdown, version: source.version, ...range },
            draft: markdown.slice(range.start, range.end),
            missed: Boolean(shown && !block),
            error: null,
          });
        },
        (err: unknown) => {
          if (token.current !== mine) return;
          setEditing(
            (current) =>
              current && {
                ...current,
                phase: PHASE.conflict,
                error: messageOf(err, t('docs.docEditor.errorLoad')),
              },
          );
        },
      );
    },
    [slug],
  );

  const setDraft = useCallback((draft: string) => {
    setEditing((current) => (current && current.phase === PHASE.ready ? { ...current, draft } : current));
  }, []);

  const save = useCallback(() => {
    const current = editing;
    if (!current?.source || current.phase !== PHASE.ready) return;
    const { markdown, version } = current.source;
    const next = replaceBlock(markdown, current.source, current.draft);
    if (next === markdown) {
      close();
      return;
    }
    const mine = token.current;
    setEditing({ ...current, phase: PHASE.saving, error: null });
    saveDocSource(slug, next, version).then(
      () => {
        if (token.current !== mine) return;
        onSaved();
        close();
      },
      (err: unknown) => {
        if (token.current !== mine) return;
        const stale = err instanceof DocThreadsError && err.code === 'version_conflict';
        if (stale) onStale();
        setEditing((now) =>
          now
            ? {
                ...now,
                phase: stale ? PHASE.conflict : PHASE.ready,
                error: stale
                  ? t('docs.docEditor.conflict', { reason: messageOf(err, '') })
                  : messageOf(err, t('docs.docEditor.errorSave')),
              }
            : now,
        );
      },
    );
  }, [editing, slug, close, onSaved, onStale]);

  // Another document in the same viewer: an edit of the old one is dropped, and its answers are not waited for.
  const [shownSlug, setShownSlug] = useState(slug);
  if (shownSlug !== slug) {
    setShownSlug(slug);
    setEditing(null);
  }
  useEffect(
    () => () => {
      token.current += 1;
    },
    [slug],
  );

  return { editing, leaving, open, cancel: close, setDraft, save };
};

interface IDocEditorCardProps {
  editor: IDocEditor;
}

/** The card the Markdown is edited in: one block by the bottom of the document, the whole text over all of it. */
export const DocEditorCard = ({ editor }: IDocEditorCardProps) => {
  const { editing, leaving, cancel, setDraft, save, open } = editor;
  const field = useRef<HTMLTextAreaElement | null>(null);
  const ready = editing?.phase === PHASE.ready;

  useEffect(() => {
    if (ready) field.current?.focus();
  }, [ready]);

  if (!editing) return null;
  const busy = editing.phase === PHASE.saving;
  const label = editing.scope === EDIT_SCOPE.block ? t('docs.docEditor.block') : t('docs.docEditor.all');

  return (
    <div
      className={cx('td-card', 'td-editor', leaving && 'is-leaving')}
      data-scope={editing.scope}
      role="dialog"
      aria-label={t('docs.docEditor.title')}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          if (!busy) cancel();
        } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          save();
        }
      }}
    >
      <div className="td-editor-head">
        <Pencil aria-hidden="true" />
        <span className="td-editor-title">{label}</span>
        <span className="td-editor-hint">{t('docs.docEditor.markdown')}</span>
        <button
          type="button"
          className="td-icon"
          title={t('docs.docViewer.cancelEsc')}
          disabled={busy}
          onClick={cancel}
        >
          <X />
        </button>
      </div>
      {editing.missed && <p className="td-editor-note">{t('docs.docEditor.missed')}</p>}
      {editing.phase === PHASE.loading ? (
        <p className="td-editor-loading" role="status">
          {t('docs.docEditor.loading')}
        </p>
      ) : (
        editing.source && (
          <textarea
            ref={field}
            className="td-editor-field"
            value={editing.draft}
            readOnly={!ready}
            spellCheck
            aria-label={label}
            onChange={(event) => setDraft(event.target.value)}
          />
        )
      )}
      {editing.error && (
        <p className="td-editor-error" role="alert">
          {editing.error}
        </p>
      )}
      <div className="td-editor-foot">
        <span className="td-editor-keys">{t('docs.docEditor.keys')}</span>
        <button type="button" className="td-share-action" disabled={busy} onClick={cancel}>
          {editing.phase === PHASE.conflict ? t('docs.docViewer.close') : t('docs.docEditor.cancel')}
        </button>
        {editing.phase === PHASE.conflict && editing.source && (
          <button type="button" className="td-share-action" data-primary onClick={() => open(editing.shown)}>
            {t('docs.docEditor.again')}
          </button>
        )}
        {editing.phase !== PHASE.conflict && (
          <button
            type="button"
            className="td-share-action"
            data-primary
            disabled={!ready}
            aria-busy={busy || undefined}
            onClick={save}
          >
            {busy ? t('docs.docEditor.saving') : t('docs.docEditor.save')}
          </button>
        )}
      </div>
    </div>
  );
};
