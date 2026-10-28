// The live player and its stage (WP3a builds it): two frames (the scene on screen and the next), swapped at scene
// boundaries and scaled to the format, driven through the bridge (tk:video-seek/-play/-pause) by the clock; or the
// published MP4 in a `<video>`. Keys: play/pause, frame step, ±5 s / ±10 s, scenes, 0–9, I/O, C, F.
import type { MachineId } from '@/next/protocol/v2';
import type {
  IVideoPick,
  IVideoRange,
  IVideoState,
  TVideoFormat,
  TVideoSource,
} from '@/next/features/designly/video/types';

export interface IVideoPlayerProps {
  machine: MachineId;
  id: string;
  video: IVideoState;
  /** The format on screen: one of the video's enabled formats. */
  format: TVideoFormat;
  onFormat: (format: TVideoFormat) => void;
  /** The frame address of the first scene's board (the slot's ticket address); null while the slot opens. */
  src: string | null;
  /** The plain address of any board once the first frame loaded. */
  frameSrc: (path: string) => string | null;
  source: TVideoSource;
  onSource: (source: TVideoSource) => void;
  /** The playhead, ms of the whole video. The player reports where it is while it plays. */
  time: number;
  onTime: (time: number) => void;
  /** The selected stretch (I/O); null when none. */
  range: IVideoRange | null;
  onRange: (range: IVideoRange | null) => void;
  /** Loop the range while playing. */
  loop: boolean;
  /** C: comment the moment (or the range) under the playhead. */
  onComment: () => void;
  /** A block picked in the scene for a comment (`tk:video-hit`). */
  onPick: (pick: IVideoPick) => void;
}

const VideoPlayer = (_props: IVideoPlayerProps) => null;

export default VideoPlayer;
