// The comments of a video (WP3b builds it): the team's (from the state) and the guests' (deck/guest-comments.ts, their
// anchor's state {scene, t0, t1, format}) merged, as a list in the left panel and as the composer with its «what I am
// commenting» chip. Adds and resolves pessimistically.
import type { MachineId } from '@/next/protocol/v2';
import type { ISiteStage } from '@/next/features/designly/site-view';
import type { IVideoCommentTarget, IVideoState } from '@/next/features/designly/video/types';

export interface IVideoCommentsProps {
  machine: MachineId;
  id: string;
  video: IVideoState;
  /** The person may write and resolve comments (role comment and above). */
  canComment: boolean;
  /** What a new comment is about; null: no composer open. */
  target: IVideoCommentTarget | null;
  onTarget: (target: IVideoCommentTarget | null) => void;
  /** Jumps the player to a comment's time, ms of the whole video. */
  onSeek: (time: number) => void;
  /** The chat a comment is sent to («В чат»). */
  stage?: ISiteStage;
}

const VideoComments = (_props: IVideoCommentsProps) => null;

export default VideoComments;
