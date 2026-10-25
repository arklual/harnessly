// The stage of a design opened in the right pane. It has no chat of its own: the chat the pane is beside is the one
// that edits the design, so a block picked on the page becomes a note whose chip lands in that chat's field (the notes
// live in stores/design-notes.ts and the field sends them), and the words of the page's tools are added to that
// chat's draft. The page itself changes when the agent writes the board's file.
import { useState } from 'react';
import { NoteCard, type IStageOptions } from '@/next/bindings/site-stage';
import { itemsOf, NO_EDIT } from '@/next/features/designly/element-style';
import type { ISiteStage } from '@/next/features/designly/site-view';
import { NotePins, type INoteDraft } from '@/next/features/designly/site-notes';
import type { ConvId } from '@/next/protocol/v2';
import { patchDesignNotes, useDesignNotes } from '@/next/stores/design-notes';
import { draftsStore, setDraft } from '@/next/stores/drafts';

let noteSeq = 0;

/** `fromChat` is the chat the pane is beside: it gets the notes and the words. */
export const usePaneStage = ({ machine, fromChat, pageUrl, port }: IStageOptions): ISiteStage => {
  const conv = fromChat as ConvId;
  const all = useDesignNotes(conv);
  // The pins and the looks are of the page on screen; the chips of the other pages stay in the field.
  const notes = all.filter((note) => note.page === pageUrl);
  const [noteDraft, setNoteDraft] = useState<INoteDraft | null>(null);
  const [picking, setPicking] = useState(false);
  const [bridged, setBridged] = useState(false);
  // The blocks the page said it no longer has: a look cannot be shown on them.
  const [goneBlocks, setGoneBlocks] = useState<readonly number[]>([]);

  const editNote = (id: string) => {
    const note = notes.find((n) => n.id === id);
    if (!note) return;
    setPicking(false);
    setNoteDraft({ picked: note.picked, at: note.at, id, text: note.text, style: note.style });
  };
  const removeNote = (id: string) => patchDesignNotes(conv, (have) => have.filter((n) => n.id !== id));
  const editing = noteDraft?.id === undefined ? -1 : all.findIndex((n) => n.id === noteDraft.id);
  const noteNumber = editing >= 0 ? editing + 1 : all.length + 1;

  return {
    mode: 'island',
    onMode: () => undefined,
    min: false,
    run: 'idle',
    float: null,
    dock: 'left',
    chatW: 0,
    chat: null,
    island: null,
    pick: bridged && noteDraft === null && picking,
    picking: bridged ? picking : null,
    onPick: () => setPicking((on) => !on),
    onPicked: (picked, at) => {
      setPicking(false);
      setNoteDraft({ picked, at, text: '', style: NO_EDIT });
    },
    onPickEnd: () => setPicking(false),
    onBridge: setBridged,
    styles: itemsOf(notes, noteDraft),
    onStyled: setGoneBlocks,
    sview: false,
    onSview: () => undefined,
    // A line of the page's tools lands in the chat's field, after what is typed there.
    onAttach: (words) => {
      const have = draftsStore.get(conv);
      const text = have?.text ?? '';
      setDraft(conv, {
        text: text.trim() === '' ? words : `${text.trimEnd()}\n${words}`,
        attachments: have?.attachments ?? [],
      });
    },
    pins: <NotePins notes={notes} draft={noteDraft} onOpen={editNote} />,
    overlay: noteDraft && (
      <NoteCard
        key={`${noteDraft.id ?? noteDraft.picked.selector}@${noteDraft.at.x},${noteDraft.at.y}`}
        machine={machine}
        n={noteNumber}
        draft={noteDraft}
        needsText={false}
        gone={noteDraft.picked.id !== null && goneBlocks.includes(noteDraft.picked.id)}
        onStyle={(style) => setNoteDraft({ ...noteDraft, style })}
        onOk={(words) => {
          if (noteDraft.id) {
            patchDesignNotes(conv, (have) =>
              have.map((n) => (n.id === noteDraft.id ? { ...n, text: words, style: noteDraft.style } : n)),
            );
          } else {
            patchDesignNotes(conv, (have) => [
              ...have,
              {
                id: `pn${++noteSeq}`,
                picked: noteDraft.picked,
                page: pageUrl,
                text: words,
                at: noteDraft.at,
                style: noteDraft.style,
                port: port ?? 0,
              },
            ]);
          }
          setNoteDraft(null);
        }}
        onCancel={() => setNoteDraft(null)}
        onDelete={() => {
          if (noteDraft.id) removeNote(noteDraft.id);
          setNoteDraft(null);
        }}
      />
    ),
  };
};
