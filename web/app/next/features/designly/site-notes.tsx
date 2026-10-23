// The person's edits on the page of a design: a note opens at the block they picked (.hx-note), the notes ride in the
// island as chips or, in «Правки», in the bar at the foot (.hx-notesbar) that sends them to the agent in one message.
import { useLayoutEffect, useRef, useState } from 'react';
import Icon from '@/next/ui/icon';
import { pickedLabel, type IPicked } from '@/next/features/designly/page-bridge';
import { plural, t } from '@/next/i18n';
import '@/next/styles/notes.css';

const NOTE_OUT_MS = 180;

export interface INote {
  id: string;
  picked: IPicked;
  /** The page the block is on: its path on the library server. */
  page: string;
  text: string;
}

export interface INoteDraft {
  picked: IPicked;
  at: { x: number; y: number; right: boolean };
}

export interface INotePopoverProps {
  n: number;
  draft: INoteDraft;
  /** «Правки» want words; the island takes a bare block too. */
  needsText: boolean;
  onOk: (text: string) => void;
  onCancel: () => void;
}

export const NotePopover = ({ n, draft, needsText, onOk, onCancel }: INotePopoverProps) => {
  const ref = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  const [closing, setClosing] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty('--nx', `${draft.at.x}px`);
    el.style.setProperty('--ny', `${draft.at.y}px`);
  }, [draft.at.x, draft.at.y]);

  const leave = (then: () => void) => {
    setClosing(true);
    window.setTimeout(then, NOTE_OUT_MS);
  };
  const ok = () => {
    if (needsText && !text.trim()) return;
    leave(() => onOk(text.trim()));
  };

  return (
    <div
      ref={ref}
      className="hx-note"
      data-side={draft.at.right ? 'end' : 'start'}
      data-state={closing ? 'closing' : 'open'}
      role="dialog"
      aria-label={t('next.notes.dialog')}
    >
      <div className="hx-note__head">
        <span className="hx-hot__pin">{n}</span>
        <span className="hx-note__target">{pickedLabel(draft.picked)}</span>
        <span className="hx-note__meta">&lt;{draft.picked.tag}&gt;</span>
      </div>
      <textarea
        className="hx-note__input"
        autoFocus
        rows={2}
        placeholder={t('next.notes.placeholder')}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            ok();
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            leave(onCancel);
          }
        }}
      />
      <div className="hx-note__foot">
        <button
          type="button"
          className="hx-note__del"
          aria-label={t('next.notes.cancel')}
          onClick={() => leave(onCancel)}
        >
          <Icon name="trash-2" size="sm" />
        </button>
        <span className="hx-spacer" />
        <button type="button" className="hx-note__ok" disabled={needsText && !text.trim()} onClick={ok}>
          {t('next.notes.ok')}
          <kbd>↵</kbd>
        </button>
      </div>
    </div>
  );
};

export const NotesBar = ({
  notes,
  shown,
  onSend,
}: {
  notes: readonly INote[];
  shown: boolean;
  onSend: () => void;
}) => (
  <div className="hx-notesbar" data-shown={shown}>
    <span className="hx-notesbar__text">
      {notes.length > 0 ? plural(notes.length, 'next.notes.count') : t('next.notes.hint')}
    </span>
    <button type="button" className="hx-notesbar__send" data-on={notes.length > 0} onClick={onSend}>
      <Icon name="arrow-up" size="sm" />
      {t('next.notes.send')}
    </button>
  </div>
);

/** The notes in the island: one chip each, the cross takes it back. */
export const NoteChips = ({
  notes,
  onRemove,
}: {
  notes: readonly INote[];
  onRemove: (id: string) => void;
}) =>
  notes.length === 0 ? null : (
    <div className="hx-island__chips">
      {notes.map((note, i) => (
        <span key={note.id} className="hx-site-chip" title={note.text || note.picked.selector}>
          <Icon name="square-dashed-mouse-pointer" size="sm" />
          {i + 1} · {pickedLabel(note.picked)}
          <button
            type="button"
            className="hx-site-chip__x"
            aria-label={t('next.notes.remove')}
            onClick={() => onRemove(note.id)}
          >
            <Icon name="x" size="sm" />
          </button>
        </span>
      ))}
    </div>
  );
