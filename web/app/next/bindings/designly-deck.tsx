// A deck open over the machine: the project of the kind `slides` from the library, its state from the deck routes
// (kept in stores/deck.ts and read again while the deck is on screen) and the deck's shell. designly-site.tsx renders
// it for such a project, in the window and in the right pane, and hands it the preview slot it opened.
import DeckView, { type IDeckViewProps } from '@/next/features/designly/deck/deck-view';

export type IDesignlyDeckProps = IDeckViewProps;

const DesignlyDeck = (props: IDesignlyDeckProps) => <DeckView {...props} />;

export default DesignlyDeck;
