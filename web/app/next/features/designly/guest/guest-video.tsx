// A guest link to a video (WP4 builds it): the published MP4 with its chapters, a switch between the formats that
// answer, a strip of comment markers, a range select and comments on a moment or a stretch (the gateway's anchor with
// state {v: 'video', scene, t0, t1, format}). Until it lands the deck's guest page shows the 16:9 MP4 with chapters.
import GuestDeck from '@/next/features/designly/guest/guest-deck';
import type { IGuestConfig } from '@/next/features/designly/guest/guest-config';

export interface IGuestVideoProps {
  /** A config whose `deck.type` is `video`. */
  config: IGuestConfig;
}

const GuestVideo = ({ config }: IGuestVideoProps) => <GuestDeck config={config} />;

export default GuestVideo;
