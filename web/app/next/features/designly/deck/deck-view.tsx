// The deck's shell: bar, strip, stage, panel and the scenes of a deck (create, edit, show, record, done, montage,
// link), with the state attributes the board defines (data-screen, data-panel, data-pick, data-full, data-drag,
// data-lmode, data-es, data-embed, data-paused). Until the shell is built it shows the design's site view.
import type { ReactNode } from 'react';
import type { ISiteAccess, ISiteStage } from '@/next/features/designly/site-view';
import type { MachineId } from '@/next/protocol/v2';

export interface IDeckBoard {
  path: string;
  title: string;
}

export interface IDeckViewProps {
  machine: MachineId;
  /** The project's id: the deck routes' `artifact`. */
  id: string;
  title: string;
  /** The deck's boards in the order of its pages; the deck's own state (notes, comments) comes from the store. */
  boards: readonly IDeckBoard[];
  /** The board on screen; null before the project is read. */
  path: string | null;
  onGo: (path: string) => void;
  /** The frame address of the board on screen: on the first frame it is the slot's ticket address. Null while the slot opens. */
  src: string | null;
  /**
   * The plain address of any board in the open slot (a second frame for the crossfade, the next slide's mini), valid
   * once the first frame has loaded `src`; null before the slot is open.
   */
  frameSrc: (path: string) => string | null;
  slotError: string | null;
  onReload: () => void;
  /** The site's stage: its `chat` is the panel's Чат tab, `context` and `ask` talk to it. */
  stage?: ISiteStage;
  /** Set in the right pane beside a chat: the compact column (`data-embed`), its chat is the host's. */
  pane?: { onBack: () => void };
  access?: ISiteAccess;
  maxed: boolean;
  onToggleMax: () => void;
  onOpenDrawer: () => void;
  /** What shows until the shell is built: the site view of the same project. */
  fallback: ReactNode;
}

const DeckView = ({ fallback }: IDeckViewProps) => <>{fallback}</>;

export default DeckView;
