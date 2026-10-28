// The timeline (WP3b builds it; read-only in the MVP): a scene track of tiles sized by duration, a moments track
// (derived moments dashed), the playhead, comment markers for moments and ranges, and a drag on the ruler that selects a
// range and offers «Комментировать», «В чат» and «Повторять».
import type { MachineId } from '@/next/protocol/v2';
import type { IVideoRange, IVideoState, TVideoFormat } from '@/next/features/designly/video/types';

export interface IVideoTimelineProps {
  machine: MachineId;
  id: string;
  video: IVideoState;
  format: TVideoFormat;
  /** The playhead, ms of the whole video. */
  time: number;
  onSeek: (time: number) => void;
  range: IVideoRange | null;
  onRange: (range: IVideoRange | null) => void;
  loop: boolean;
  onLoop: (loop: boolean) => void;
  /** «Комментировать» on the range: the view opens the composer on it. */
  onComment: (range: IVideoRange) => void;
  /** «В чат»: the annotation text (`<annotation n kind="video">`) for the chat's context. */
  onSendToChat: (annotation: string) => void;
}

const VideoTimeline = (_props: IVideoTimelineProps) => null;

export default VideoTimeline;
