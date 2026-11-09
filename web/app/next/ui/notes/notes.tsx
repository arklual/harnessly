// The language of numbered annotations, shared by the pane's browser (features/pane/annotation-layer.tsx) and the
// chat's feed (features/chat/selbar.tsx): a numbered dot on what is annotated, the compact row of its comment that opens
// beside the dot, and the floating bar «Аннотирование · N». The host knows where its marks stand: it writes the place
// into the mark's --x / --y and data-flip / data-up (a row that would run past the right or the bottom edge opens on the
// other side), and keeps the list; these parts only draw and answer.
import { useState, type ReactNode, type Ref } from 'react';
import { t } from '@/next/i18n';
import Icon from '@/next/ui/icon';
import { PRESENCE, usePresence, usePresentFlag } from '@/next/ui/presence';
import '@/next/styles/notes-shared.css';

/** Words cut to a length, with an ellipsis. */
export const clipQuote = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1).trim()}…` : text;

/** The comment row's exit and the bar's, as long as hx-note-pop-out / hx-note-bar-out in notes-shared.css. */
export const NOTE_OUT_MS = 160;
/** A row that would run past these edges opens on the other side of its dot. */
export const NOTE_ROW_W = 280;
export const NOTE_ROW_H = 96;

interface INoteRowProps {
  comment: string;
  open: boolean;
  placeholder: string;
  label: string;
  onCommit: (comment: string) => void;
  onRemove: () => void;
  onCancel: () => void;
}

/** The comment of one mark: a field and ✓; Enter keeps it, Esc leaves it; 🗑 takes the mark away. */
export const NoteRow = ({
  comment,
  open,
  placeholder,
  label,
  onCommit,
  onRemove,
  onCancel,
}: INoteRowProps) => {
  const [text, setText] = useState(comment);
  return (
    <form
      className="hx-note__row"
      data-state={open ? 'open' : 'closing'}
      aria-label={label}
      onSubmit={(event) => {
        event.preventDefault();
        onCommit(text.trim());
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <input
        className="hx-note__input"
        value={text}
        autoFocus
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(event) => setText(event.target.value)}
      />
      <button
        type="button"
        className="hx-note__btn"
        aria-label={t('next.pane.annot.remove')}
        onClick={onRemove}
      >
        <Icon name="trash-2" size="sm" />
      </button>
      <button type="submit" className="hx-note__btn" data-primary aria-label={t('next.pane.annot.save')}>
        <Icon name="check" size="sm" />
      </button>
    </form>
  );
};

export interface INoteMarkProps {
  markRef: Ref<HTMLDivElement>;
  n: number;
  /** The dot's name for a screen reader: «Аннотация 2: …». */
  label: string;
  comment: string;
  editing: boolean;
  leaving: boolean;
  /** Not where it can be seen (another page, the words scrolled away): it fades and takes no clicks. */
  away?: boolean;
  sending?: boolean;
  /** For a moment after its chip in the field was pressed: the dot calls itself out. */
  flash?: boolean;
  rowLabel: string;
  placeholder: string;
  onOpen: () => void;
  onCommit: (comment: string) => void;
  onRemove: () => void;
  onCancel: () => void;
}

/** One mark: the numbered dot (hollow while it has no word) and its row while it is edited. */
export const NoteMark = ({
  markRef,
  n,
  label,
  comment,
  editing,
  leaving,
  away = false,
  sending = false,
  flash = false,
  rowLabel,
  placeholder,
  onOpen,
  onCommit,
  onRemove,
  onCancel,
}: INoteMarkProps) => {
  const row = usePresentFlag(editing, NOTE_OUT_MS);
  return (
    <div
      ref={markRef}
      className="hx-note__mark"
      data-editing={editing || undefined}
      data-leaving={leaving || undefined}
      data-away={away || undefined}
      data-sending={sending || undefined}
      data-flash={flash || undefined}
      data-empty={comment === '' || undefined}
    >
      <button
        type="button"
        className="hx-note__dot"
        aria-label={label}
        tabIndex={leaving || away ? -1 : undefined}
        // A press on the dot must not take a selection of the page's words away.
        onPointerDown={(event) => event.preventDefault()}
        onClick={onOpen}
      >
        <span key={n} className="hx-note__num">
          {n}
        </span>
      </button>
      {row.mounted && (
        <NoteRow
          comment={comment}
          open={row.state === PRESENCE.open}
          label={rowLabel}
          placeholder={placeholder}
          onCommit={onCommit}
          onRemove={onRemove}
          onCancel={onCancel}
        />
      )}
    </div>
  );
};

interface INoteBarButtonProps {
  icon: string;
  label: string;
  disabled?: boolean;
  pressed?: boolean;
  onClick: () => void;
}

export const NoteBarButton = ({ icon, label, disabled, pressed, onClick }: INoteBarButtonProps) => (
  <button
    type="button"
    className="hx-note__tool hx-tipped"
    aria-label={label}
    aria-pressed={pressed}
    aria-disabled={disabled || undefined}
    onClick={() => !disabled && onClick()}
  >
    <Icon name={icon} size="sm" />
    <span className="hx-tip">{label}</span>
  </button>
);

interface INoteBarProps {
  /** The bar stands; false lets it leave with its exit. */
  visible: boolean;
  count: number;
  /** «Отправить» was pressed: the button waits until the marks are gone. */
  sending?: boolean;
  sendLabel: string;
  onSend: () => void;
  /** The host's tools before «Отправить» (hide, delete all) and after it (close). */
  tools?: ReactNode;
  after?: ReactNode;
  className?: string;
}

/** «Аннотирование · N» with the host's tools and «Отправить». */
export const NoteBar = ({
  visible,
  count,
  sending = false,
  sendLabel,
  onSend,
  tools,
  after,
  className,
}: INoteBarProps) => {
  // The count the bar had while it leaves, so «0» does not flash in its exit.
  const bar = usePresence(visible ? count : null, NOTE_OUT_MS);
  if (bar.value === null) return null;
  const empty = count === 0;
  return (
    <div
      className={className ? `hx-note__bar ${className}` : 'hx-note__bar'}
      role="toolbar"
      aria-label={t('next.pane.annot.title')}
      data-state={bar.state === PRESENCE.closing ? 'closing' : 'open'}
    >
      <span className="hx-note__title">{t('next.pane.annot.bar', { n: bar.value })}</span>
      {tools}
      <button
        type="button"
        className="hx-note__send"
        aria-disabled={empty || sending || undefined}
        aria-busy={sending || undefined}
        onClick={() => !empty && !sending && onSend()}
      >
        {sendLabel}
      </button>
      {after}
    </div>
  );
};
