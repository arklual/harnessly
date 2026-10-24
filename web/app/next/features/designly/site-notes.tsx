// The person's edits on the page of a design: a note opens at the block they picked (the card .hx-note.hx-ann), a pin
// with its number stays on the block, the notes ride over the island's field as a strip «N annotations» with a list, or,
// in «Правки», in the bar at the foot (.hx-notesbar) that sends them to the agent in one message.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Icon from '@/next/ui/icon';
import { pickedLabel, type IPicked } from '@/next/features/designly/page-bridge';
import { plural, t } from '@/next/i18n';
import { PRESENCE, useLeavingList, usePresence, usePresentFlag } from '@/next/ui/presence';
import '@/next/styles/notes.css';

const NOTE_OUT_MS = 180;
const LIST_OUT_MS = 200;
const PIN_OUT_MS = 200;
const LASSO_OUT_MS = 160;

/** Where a note opens: the block's bottom-left corner in the section's pixels, and the side it opens to. */
export interface INoteAt {
  x: number;
  y: number;
  right: boolean;
}

export interface INote {
  id: string;
  picked: IPicked;
  /** The page the block is on: its path on the library server. */
  page: string;
  text: string;
  /** Where its card opens again, from the pin or the list. */
  at: INoteAt;
}

export interface INoteDraft {
  picked: IPicked;
  at: INoteAt;
  /** The note being changed; without it the card makes a new one. */
  id?: string;
  /** The words the card opens with. */
  text: string;
}

/** The microphone of the card: dictation puts the words into the card's field. */
export interface INoteMic {
  recording: boolean;
  onToggle: () => void;
}

export interface INotePopoverProps {
  n: number;
  draft: INoteDraft;
  text: string;
  onText: (text: string) => void;
  mic: INoteMic | null;
  /** «Правки» want words; the island takes a bare block too. */
  needsText: boolean;
  onOk: (text: string) => void;
  onCancel: () => void;
  /** The trash: a new card is dropped, a note is taken back. */
  onDelete: () => void;
}

export const NotePopover = ({
  n,
  draft,
  text,
  onText,
  mic,
  needsText,
  onOk,
  onCancel,
  onDelete,
}: INotePopoverProps) => {
  const ref = useRef<HTMLDivElement>(null);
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
      className="hx-note hx-ann"
      data-side={draft.at.right ? 'end' : 'start'}
      data-state={closing ? 'closing' : 'open'}
      role="dialog"
      aria-label={t('next.notes.dialog')}
    >
      <div className="hx-ann__row">
        <span className="hx-ann__n">{n}</span>
        <textarea
          className="hx-ann__input"
          autoFocus
          rows={1}
          placeholder={t('next.notes.placeholder')}
          value={text}
          onChange={(event) => onText(event.target.value)}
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
      </div>
      <div className="hx-ann__foot">
        <button type="button" className="hx-ann__cancel" onClick={() => leave(onCancel)}>
          {t('next.notes.revert')}
        </button>
        <button
          type="button"
          className="hx-ann__icon hx-tipped"
          aria-label={t('next.notes.delete')}
          onClick={() => leave(onDelete)}
        >
          <Icon name="trash-2" size="sm" />
          <span className="hx-tip">{t('next.notes.deleteTip')}</span>
        </button>
        <span className="hx-spacer" />
        {mic && (
          <button
            type="button"
            className="hx-ann__icon hx-ann__mic hx-tipped"
            data-rec={mic.recording}
            aria-label={t('next.notes.dictate')}
            onClick={mic.onToggle}
          >
            <Icon name="mic" />
            <span className="hx-tip" data-align="end">
              {t('next.notes.dictate')}
            </span>
          </button>
        )}
        <button
          type="button"
          className="hx-ann__ok hx-tipped"
          aria-label={t('next.notes.toMessage')}
          disabled={needsText && !text.trim()}
          onClick={ok}
        >
          <Icon name="arrow-up" />
          <span className="hx-tip" data-align="end">
            {t('next.notes.toMessage')}
            <kbd>↵</kbd>
          </span>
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

const EMPTY_NOTES: readonly INote[] = [];

/** A note's number: the notes that stay before it, and itself (one that is leaving keeps the place it had). */
const numberAt = (rows: readonly { leaving: boolean }[], index: number) =>
  rows.slice(0, index).filter((row) => !row.leaving).length + 1;

/** A pin on a block: the frame, the number at the corner and, on hover, the note's words. */
const NotePin = ({
  note,
  n,
  open,
  leaving,
  onOpen,
}: {
  note: INote;
  n: number;
  open: boolean;
  leaving: boolean;
  onOpen: () => void;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const { rect } = note.picked;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty('--x', `${rect.x}px`);
    el.style.setProperty('--y', `${rect.y}px`);
    el.style.setProperty('--w', `${rect.width}px`);
    el.style.setProperty('--h', `${rect.height}px`);
  }, [rect.x, rect.y, rect.width, rect.height]);
  return (
    <div
      ref={ref}
      className="hx-npin"
      data-open={open}
      data-state={leaving ? PRESENCE.closing : PRESENCE.open}
    >
      <button
        type="button"
        className="hx-npin__dot"
        aria-label={t('next.notes.pin', { n, label: pickedLabel(note.picked) })}
        onClick={onOpen}
      >
        {n}
      </button>
      {note.text && <span className="hx-npin__tip">{note.text}</span>}
    </div>
  );
};

/** The frame of the block a new note is being written for. */
const NoteLasso = ({ rect }: { rect: IPicked['rect'] | null }) => {
  const ref = useRef<HTMLDivElement>(null);
  const { value, state } = usePresence(rect, LASSO_OUT_MS);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !value) return;
    el.style.setProperty('--lx', `${value.x}px`);
    el.style.setProperty('--ly', `${value.y}px`);
    el.style.setProperty('--lw', `${value.width}px`);
    el.style.setProperty('--lh', `${value.height}px`);
  }, [value]);
  if (!value) return null;
  return <div ref={ref} className="hx-lasso" data-on={state === PRESENCE.open} aria-hidden="true" />;
};

/** The notes on the page itself, in the page's viewport pixels: they scale with it. */
export const NotePins = ({
  notes,
  draft,
  onOpen,
}: {
  notes: readonly INote[];
  draft: INoteDraft | null;
  onOpen: (id: string) => void;
}) => {
  const pins = useLeavingList(notes, (note) => note.id, PIN_OUT_MS);
  return (
    <>
      {pins.map(({ item, leaving }, index) => (
        <NotePin
          key={item.id}
          note={item}
          n={numberAt(pins, index)}
          open={draft?.id === item.id}
          leaving={leaving}
          onOpen={() => onOpen(item.id)}
        />
      ))}
      <NoteLasso rect={draft && draft.id === undefined ? draft.picked.rect : null} />
    </>
  );
};

/** One row of the list: the number on the block's mark, what it is and what was asked, the pencil and the trash. */
const AnnRow = ({
  note,
  n,
  index,
  leaving,
  onEdit,
  onRemove,
}: {
  note: INote;
  n: number;
  index: number;
  leaving: boolean;
  onEdit: () => void;
  onRemove: () => void;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    ref.current?.style.setProperty('--i', String(index));
  }, [index]);
  return (
    <div ref={ref} className="hx-anns__item" data-leaving={leaving}>
      <span className="hx-anns__thumb" data-img="false">
        <Icon name="square-dashed-mouse-pointer" size="sm" />
        <span className="hx-anns__n">{n}</span>
      </span>
      <div className="hx-anns__body">
        <div className="hx-anns__head">
          <code className="hx-anns__tag">{note.picked.tag}</code>
          <span className="hx-anns__target">{pickedLabel(note.picked)}</span>
        </div>
        {note.text && <div className="hx-anns__text">{note.text}</div>}
      </div>
      <div className="hx-anns__acts">
        <button
          type="button"
          className="hx-anns__act hx-tipped"
          aria-label={t('next.notes.edit')}
          onClick={onEdit}
        >
          <Icon name="pencil" size="sm" />
          <span className="hx-tip" data-align="end">
            {t('next.notes.edit')}
          </span>
        </button>
        <button
          type="button"
          className="hx-anns__act hx-tipped"
          data-danger="true"
          aria-label={t('next.notes.remove')}
          onClick={onRemove}
        >
          <Icon name="trash-2" size="sm" />
          <span className="hx-tip" data-align="end">
            {t('next.notes.remove')}
          </span>
        </button>
      </div>
    </div>
  );
};

/** Over the island's field: «N annotations» with the cross that takes them all back; the button opens the list, where
 *  a note is changed or taken back. The strip leaves with the last note, the list with its own animation. */
export const NoteStrip = ({
  notes,
  onEdit,
  onRemove,
  onClear,
}: {
  notes: readonly INote[];
  onEdit: (id: string) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
}) => {
  const [open, setOpen] = useState(false);
  const kept = usePresence(notes.length > 0 ? notes : null, LIST_OUT_MS);
  const list = usePresentFlag(open && notes.length > 0, LIST_OUT_MS);
  const rows = useLeavingList(kept.value ?? EMPTY_NOTES, (note) => note.id, LIST_OUT_MS);

  // A press outside the strip and Esc close the list.
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (!(event.target as Element).closest('.hx-anns')) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (kept.value === null) return null;
  return (
    <div className="hx-island__chips">
      <div className="hx-anns" data-gone={kept.state === PRESENCE.closing}>
        {list.mounted && (
          <div
            className="hx-anns__list"
            data-state={list.state}
            role="dialog"
            aria-label={t('next.notes.annotations')}
          >
            {rows.map(({ item, leaving }, index) => (
              <AnnRow
                key={item.id}
                note={item}
                n={numberAt(rows, index)}
                index={index}
                leaving={leaving}
                onEdit={() => {
                  setOpen(false);
                  onEdit(item.id);
                }}
                onRemove={() => {
                  if (notes.length <= 1) setOpen(false);
                  onRemove(item.id);
                }}
              />
            ))}
          </div>
        )}
        <span className="hx-anns__chip" data-open={open}>
          <button
            type="button"
            className="hx-anns__main"
            aria-expanded={open}
            onClick={() => setOpen((on) => !on)}
          >
            <Icon name="message-square-text" size="sm" />
            <span>{plural(kept.value.length, 'next.notes.annotationsCount')}</span>
            <Icon name="chevron-up" size="sm" className="hx-anns__chev" />
          </button>
          <button
            type="button"
            className="hx-anns__x"
            aria-label={t('next.notes.clear')}
            onClick={() => {
              setOpen(false);
              onClear();
            }}
          >
            <Icon name="x" size="sm" />
          </button>
        </span>
      </div>
    </div>
  );
};
