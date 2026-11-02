// A Word file in the pane: a sheet of paper with the file's own text, typed into in place. A change goes into the file's XML at
// once and to the disk a moment later; what is not text stays in the file as it came. Its own chunk.
import { useCallback, useEffect, useEffectEvent, useRef } from 'react';
import type { MachineId } from '@/next/protocol/v2';
import { t } from '@/next/i18n';
import LoadFailed from '@/next/ui/load-failed';
import { parsePagePlace } from '@/next/features/pane/file-place';
import FileHistory from '@/next/features/pane/file-history';
import { passageSelection, type IFileSelection } from '@/next/features/pane/file-selection';
import { SAVE, SaveConflict, SaveWord } from '@/next/features/pane/file-save-state';
import { useOfficeFile, type IOfficeKind } from '@/next/features/pane/use-office-file';
import {
  docxSnapshot,
  joinToPrevious,
  mergeDocx,
  paragraphText,
  readDocx,
  replaceRange,
  setParagraphText,
  writeDocx,
  type IDocxBook,
  type IDocxPlace,
} from '@/next/features/pane/docx/docx-core';
import { drawDocx, DocxImages, headingBefore, looksToCss } from '@/next/features/pane/docx/docx-draw';

export interface IDocxViewProps {
  machine: MachineId;
  path: string;
  src: string;
  name: string;
  onSelection?: (selection: IFileSelection | null) => void;
  /** A paragraph, from 1, the agent asked to show; onPlaced when it is there. */
  place?: string | null;
  onPlaced?: () => void;
}

const DOCX: IOfficeKind<IDocxBook, readonly string[]> = {
  read: readDocx,
  write: writeDocx,
  snapshot: docxSnapshot,
  merge: mergeDocx,
};

const REPORT_PAUSE_MS = 200;
/** Typing with pauses shorter than this is one step of undo. */
const UNDO_BURST_MS = 800;
const MAX_UNDO = 30;

const paragraphOf = (node: Node | null): HTMLElement | null => {
  const home = node instanceof Element ? node : (node?.parentElement ?? null);
  return home?.closest<HTMLElement>('[data-p]') ?? null;
};

const indexOf = (element: HTMLElement): number => Number(element.dataset.p);

/** The words of a drawn paragraph: tabs and pictures hold no text, and a line break is not a word. */
const drawnText = (element: HTMLElement): string => (element.textContent ?? '').replace(/\n/g, '');

const offsetIn = (element: HTMLElement, node: Node, offset: number): number => {
  const range = document.createRange();
  range.setStart(element, 0);
  range.setEnd(node, offset);
  return range.toString().replace(/\n/g, '').length;
};

const placeOf = (node: Node | null, offset: number): IDocxPlace | null => {
  const element = paragraphOf(node);
  return element && node ? { index: indexOf(element), offset: offsetIn(element, node, offset) } : null;
};

const putCaret = (page: HTMLElement, place: IDocxPlace) => {
  const element = page.querySelector<HTMLElement>(`[data-p="${place.index}"]`);
  const selection = document.getSelection();
  if (!element || !selection) return;
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let left = place.offset;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const size = node.textContent?.length ?? 0;
    if (left <= size) {
      selection.collapse(node, left);
      return;
    }
    left -= size;
  }
  selection.collapse(element, element.childNodes.length);
};

const caretIn = (root: HTMLElement): IDocxPlace | null => {
  const selection = document.getSelection();
  if (!selection?.anchorNode || !root.contains(selection.anchorNode)) return null;
  return placeOf(selection.focusNode, selection.focusOffset);
};

const DocxView = ({ machine, path, src, name, onSelection, place, onPlaced }: IDocxViewProps) => {
  const file = useOfficeFile({ machine, path, src, kind: DOCX });
  const { book, touch } = file;
  const scroller = useRef<HTMLDivElement | null>(null);
  const page = useRef<HTMLDivElement | null>(null);
  const sheet = useRef<HTMLStyleElement | null>(null);
  const images = useRef<DocxImages | null>(null);
  const undo = useRef<Element[]>([]);
  const redo = useRef<Element[]>([]);
  const lastEdit = useRef(0);
  const composing = useRef(false);

  const draw = useCallback((next: IDocxBook, caret: IDocxPlace | null) => {
    const root = page.current;
    if (!root || !images.current) return;
    drawDocx(root, next, images.current);
    if (sheet.current) sheet.current.textContent = looksToCss(next.looks);
    root.style.setProperty('--hx-docx-page', `${Math.round(next.pageWidth)}px`);
    if (caret) putCaret(root, caret);
  }, []);

  // The book came: first opened, read again because the file changed, or with the edits put on top of a change. The scroll and
  // the caret stay where they were.
  useEffect(() => {
    if (!book) return;
    images.current?.stop();
    images.current = new DocxImages(book);
    undo.current = [];
    redo.current = [];
    const top = scroller.current?.scrollTop ?? 0;
    draw(book, page.current ? caretIn(page.current) : null);
    if (scroller.current) scroller.current.scrollTop = top;
  }, [book, draw]);
  useEffect(() => () => images.current?.stop(), []);

  const remember = () => {
    if (!book) return;
    undo.current.push(book.doc.documentElement.cloneNode(true) as Element);
    if (undo.current.length > MAX_UNDO) undo.current.shift();
    redo.current = [];
  };

  const putBack = (from: Element[], to: Element[]) => {
    const state = from.pop();
    if (!book || !state) return;
    const caret = page.current ? caretIn(page.current) : null;
    to.push(book.doc.documentElement.cloneNode(true) as Element);
    book.doc.replaceChild(state, book.doc.documentElement);
    book.walk();
    draw(book, caret);
    touch();
  };

  const onBeforeInput = useEffectEvent((event: InputEvent) => {
    const selection = document.getSelection();
    const type = event.inputType;
    if (!book || !selection?.anchorNode || !selection.focusNode) {
      event.preventDefault();
      return;
    }
    if (type === 'historyUndo' || type === 'historyRedo') {
      event.preventDefault();
      if (type === 'historyUndo') putBack(undo.current, redo.current);
      else putBack(redo.current, undo.current);
      return;
    }
    if (type === 'insertFromDrop' || type === 'deleteByDrag') {
      event.preventDefault();
      return;
    }
    const a = placeOf(selection.anchorNode, selection.anchorOffset);
    const b = placeOf(selection.focusNode, selection.focusOffset);
    if (!a || !b) {
      event.preventDefault();
      return;
    }
    const inOrder = a.index < b.index || (a.index === b.index && a.offset <= b.offset);
    const from = inOrder ? a : b;
    const to = inOrder ? b : a;
    const now = performance.now();
    const burst = now - lastEdit.current < UNDO_BURST_MS;
    lastEdit.current = now;

    const change = (text: string) => {
      event.preventDefault();
      remember();
      const caret = replaceRange(book, from, to, text);
      if (!caret) {
        undo.current.pop();
        return;
      }
      book.walk();
      draw(book, caret);
      touch();
    };

    if (type === 'insertParagraph' || type === 'insertLineBreak') {
      change('\n');
      return;
    }
    const collapsed = from.index === to.index && from.offset === to.offset;
    if (type === 'deleteContentBackward' && collapsed && from.offset === 0) {
      event.preventDefault();
      remember();
      const at = joinToPrevious(book, from.index);
      if (at === null) {
        undo.current.pop();
        return;
      }
      book.walk();
      draw(book, { index: from.index - 1, offset: at });
      touch();
      return;
    }
    if (
      type === 'deleteContentForward' &&
      collapsed &&
      from.offset === paragraphText(book, from.index).length
    ) {
      event.preventDefault();
      remember();
      const at = joinToPrevious(book, from.index + 1);
      if (at === null) {
        undo.current.pop();
        return;
      }
      book.walk();
      draw(book, { index: from.index, offset: at });
      touch();
      return;
    }
    // Across paragraphs the browser would rearrange the page: the file's XML takes the change and the page is drawn from it.
    if (from.index !== to.index) {
      change(type === 'insertText' ? (event.data ?? '') : '');
      return;
    }
    if (!burst) remember();
  });

  // What the browser typed into a paragraph goes into the file.
  const onInput = useEffectEvent(() => {
    if (composing.current || !book) return;
    const selection = document.getSelection();
    const element = paragraphOf(selection?.anchorNode ?? null);
    if (!element) return;
    if (setParagraphText(book, indexOf(element), drawnText(element))) touch();
  });

  const onPaste = useEffectEvent((event: ClipboardEvent) => {
    event.preventDefault();
    const selection = document.getSelection();
    if (!book || !selection?.anchorNode || !selection.focusNode) return;
    const a = placeOf(selection.anchorNode, selection.anchorOffset);
    const b = placeOf(selection.focusNode, selection.focusOffset);
    if (!a || !b) return;
    const inOrder = a.index < b.index || (a.index === b.index && a.offset <= b.offset);
    remember();
    const caret = replaceRange(
      book,
      inOrder ? a : b,
      inOrder ? b : a,
      event.clipboardData?.getData('text/plain') ?? '',
    );
    if (!caret) {
      undo.current.pop();
      return;
    }
    book.walk();
    draw(book, caret);
    touch();
  });

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 'z' && !event.shiftKey) {
      event.preventDefault();
      putBack(undo.current, redo.current);
    } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
      event.preventDefault();
      putBack(redo.current, undo.current);
    }
  });

  // A link opens with Ctrl or Cmd held, as a plain click puts the caret in it.
  const onClick = useEffectEvent((event: MouseEvent) => {
    const link = event.target instanceof Element ? event.target.closest('a') : null;
    if (!link) return;
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) window.open(link.href, '_blank', 'noopener,noreferrer');
  });

  useEffect(() => {
    const root = page.current;
    if (!root) return;
    const compose = (on: boolean) => () => {
      composing.current = on;
      if (!on) onInput();
    };
    const start = compose(true);
    const end = compose(false);
    const beforeInput = (event: InputEvent) => onBeforeInput(event);
    const input = () => onInput();
    const paste = (event: ClipboardEvent) => onPaste(event);
    const key = (event: KeyboardEvent) => onKeyDown(event);
    const click = (event: MouseEvent) => onClick(event);
    root.addEventListener('beforeinput', beforeInput);
    root.addEventListener('input', input);
    root.addEventListener('paste', paste);
    root.addEventListener('keydown', key);
    root.addEventListener('click', click);
    root.addEventListener('compositionstart', start);
    root.addEventListener('compositionend', end);
    return () => {
      root.removeEventListener('beforeinput', beforeInput);
      root.removeEventListener('input', input);
      root.removeEventListener('paste', paste);
      root.removeEventListener('keydown', key);
      root.removeEventListener('click', click);
      root.removeEventListener('compositionstart', start);
      root.removeEventListener('compositionend', end);
    };
  }, []);

  // A passage selected goes to the chat. Only what happens in the page counts: going to the field to write about it moves the
  // browser's selection away, and that takes nothing back.
  const reportText = useEffectEvent(() => {
    const selection = document.getSelection();
    const root = page.current;
    const anchor = selection?.anchorNode ?? null;
    if (!selection || !root || !anchor || !book || !root.contains(anchor)) return;
    if (selection.isCollapsed) {
      onSelection?.(null);
      return;
    }
    const text = selection.toString().trim();
    const element = paragraphOf(anchor);
    if (!text || !element) return;
    const index = indexOf(element);
    onSelection?.(passageSelection(index + 1, headingBefore(book, index), text));
  });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onChange = () => {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(reportText, REPORT_PAUSE_MS);
    };
    document.addEventListener('selectionchange', onChange);
    return () => {
      document.removeEventListener('selectionchange', onChange);
      if (timer !== null) clearTimeout(timer);
    };
  }, []);

  // The agent asked to show a paragraph.
  const goToPlace = useEffectEvent((asked: string) => {
    const number = parsePagePlace(asked);
    const element =
      number === null ? null : page.current?.querySelector<HTMLElement>(`[data-p="${number - 1}"]`);
    if (element) {
      element.scrollIntoView({ block: 'center' });
      element.dataset.flash = 'true';
      element.addEventListener('animationend', () => delete element.dataset.flash, { once: true });
    }
    onPlaced?.();
  });
  const ready = book !== null;
  useEffect(() => {
    if (place && ready) goToPlace(place);
  }, [place, ready]);

  if (file.failed !== null)
    return <LoadFailed title={t('next.docx.failed')} reason={file.failed} onRetry={file.reload} />;

  return (
    <div className="hx-docx">
      <div className="hx-docx__bar">
        <SaveWord save={file.save} />
        <FileHistory machine={machine} path={path} current={file.revision} onRestored={file.reload} />
      </div>
      {file.save === SAVE.conflict && <SaveConflict onReload={file.reload} onOverwrite={file.overwrite} />}
      <div className="hx-docx__scroll" ref={scroller}>
        <style ref={sheet} />
        {!ready && <span className="hx-sk hx-docx__wait" role="status" aria-label={t('next.docx.opening')} />}
        <div
          ref={page}
          className="hx-docx__page"
          data-ready={ready ? 'true' : undefined}
          aria-label={name}
          contentEditable="plaintext-only"
          suppressContentEditableWarning
          spellCheck={false}
        />
      </div>
    </div>
  );
};

export default DocxView;
