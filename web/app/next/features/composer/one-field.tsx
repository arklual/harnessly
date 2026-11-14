// One field for the whole window (HRN-1362): a chat, a new chat, Settings, Sinopia's start and its island do not each
// mount a field of their own — they lend the one the window keeps. A screen still decides everything about it (the
// words, the files, the model, what sending does) and hands that to the field as props; the field itself stays mounted
// and its node moves into the screen's place, so it keeps its focus, its caret, an open menu and its size, and a view
// transition carries one element from one screen to the next. Fields outside the main area — the right pane's chat,
// a card in the feed — are their own, as before.
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import Composer, { type IComposerProps } from '@/next/features/composer/composer';
import { AttachmentSrc } from '@/next/ui/attachment-thumb';

type TSrcOf = React.ContextType<typeof AttachmentSrc>;

interface ILent {
  props: IComposerProps;
  srcOf: TSrcOf;
}

/** Who holds the field: the screens that lend it, the last mounted on top. */
const lenders: { token: object; lent: ILent; slot: HTMLElement | null }[] = [];
const listeners = new Set<() => void>();
let snapshot: ILent | null = null;
let host: HTMLDivElement | null = null;

const emit = () => {
  snapshot = lenders.at(-1)?.lent ?? null;
  for (const listener of listeners) listener();
};

const theHost = (): HTMLDivElement => {
  if (!host) {
    host = document.createElement('div');
    host.className = 'hx-onefield';
  }
  return host;
};

/** The field goes where the top screen keeps its place; focus inside it survives the move. */
const place = () => {
  const top = lenders.at(-1);
  if (!top?.slot) return;
  const node = theHost();
  if (node.parentElement === top.slot) return;
  const had = focusIn(node) ?? refocus;
  refocus = null;
  top.slot.appendChild(node);
  had?.focus({ preventScroll: true });
};

/** What had focus in the field when its screen left: the screen's node goes away with it, the next one gets it back. */
let refocus: HTMLElement | null = null;

const focusIn = (node: HTMLElement): HTMLElement | null => {
  const focused = document.activeElement;
  return focused instanceof HTMLElement && node.contains(focused) ? focused : null;
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const read = () => snapshot;
/** The screen holds the window's field: it is the top one, or about to be — mounted and not registered yet. */
const holding = (token: object) => {
  const at = lenders.findIndex((l) => l.token === token);
  return at < 0 || at === lenders.length - 1;
};

const lend = (token: object, lent: ILent, slot: HTMLElement | null) => {
  const me = lenders.find((l) => l.token === token);
  if (me) {
    me.lent = lent;
    if (lenders.at(-1) === me) emit();
    return;
  }
  lenders.push({ token, lent, slot });
  emit();
  place();
};

const giveBack = (token: object) => {
  const at = lenders.findIndex((l) => l.token === token);
  if (at < 0) return;
  if (at === lenders.length - 1 && host) {
    refocus = focusIn(host);
    // Only the screen that comes in the same commit takes it; later the focus is the person's again.
    queueMicrotask(() => {
      refocus = null;
    });
  }
  lenders.splice(at, 1);
  emit();
  place();
};

/** The window's field; mounted once, by the frame, for as long as the window lives. */
export const OneFieldRoot = () => {
  const lent = useSyncExternalStore(subscribe, read, () => null);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <AttachmentSrc.Provider value={lent?.srcOf ?? noSrc}>
      {lent && <Composer {...lent.props} />}
    </AttachmentSrc.Provider>,
    theHost(),
  );
};

const noSrc: TSrcOf = () => null;

/** The main area: a field in it lends the window's one. */
export const MainField = createContext(false);

export const MainFieldArea = ({ children }: { children: ReactNode }) => (
  <MainField.Provider value>{children}</MainField.Provider>
);

/** A screen's place for the window's field, with what the field is for on this screen. */
const LentField = (props: IComposerProps) => {
  const srcOf = useContext(AttachmentSrc);
  const slot = useRef<HTMLDivElement>(null);
  const [token] = useState(() => ({}));
  // Before it is registered a screen is about to be the top one: no field of its own for a moment.
  const holds = useSyncExternalStore(
    subscribe,
    () => holding(token),
    () => true,
  );

  // Each render hands the field what this screen wants of it; the first one registers the screen as the top one.
  useLayoutEffect(() => lend(token, { props, srcOf }, slot.current));
  useLayoutEffect(() => () => giveBack(token), [token]);

  return (
    <div ref={slot} className="hx-onefield__slot">
      {/* Another screen of the main area holds the window's field: this one keeps a field of its own meanwhile. */}
      {!holds && <Composer {...props} />}
    </div>
  );
};

/** The field of a screen: the window's one in the main area, a field of its own anywhere else. */
const ScreenField = (props: IComposerProps) =>
  useContext(MainField) ? <LentField {...props} /> : <Composer {...props} />;

export default ScreenField;
