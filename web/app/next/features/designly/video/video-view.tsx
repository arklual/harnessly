// The video's shell (WP3c builds it): bar, stage with the player, timeline, and the left panel with the chat and the
// comments. The view holds what the parts share — the format on screen, the playhead, the selected range, the source
// (live or MP4) and what a comment is about — and hands it to the player (video-player.tsx), the timeline
// (video-timeline.tsx) and the comments (video-comments.tsx). Until the shell lands it shows `fallback`, the site view of
// the same project, so nothing regresses.
import type { ReactNode } from 'react';
import type { ISiteAccess, ISiteStage } from '@/next/features/designly/site-view';
import type { MachineId } from '@/next/protocol/v2';

export interface IVideoBoard {
  path: string;
  title: string;
}

export interface IVideoViewProps {
  machine: MachineId;
  /** The project's id: the video routes' `artifact`. */
  id: string;
  title: string;
  /** The video's boards (scenes) in the order of its pages; the video's own state comes from the store. */
  boards: readonly IVideoBoard[];
  /** The board on screen; null before the project is read. */
  path: string | null;
  onGo: (path: string) => void;
  /** The frame address of the board on screen: on the first frame it is the slot's ticket address. Null while the slot opens. */
  src: string | null;
  /** The plain address of any board in the open slot (the next scene's frame), valid once the first frame loaded `src`. */
  frameSrc: (path: string) => string | null;
  slotError: string | null;
  onReload: () => void;
  /** The site's stage: its `chat` is the panel's chat tab, `context` and `ask` talk to it. */
  stage?: ISiteStage;
  /** Set in the right pane beside a chat: the compact column, its chat is the host's. */
  pane?: { onBack: () => void };
  access?: ISiteAccess;
  maxed: boolean;
  onToggleMax: () => void;
  onOpenDrawer: () => void;
  /** What shows until the shell is built: the site view of the same project. */
  fallback: ReactNode;
  /** The video's state could not be read: why (the shell still shows the boards). */
  videoError?: string | null;
}

const VideoView = ({ fallback }: IVideoViewProps) => <>{fallback}</>;

export default VideoView;
