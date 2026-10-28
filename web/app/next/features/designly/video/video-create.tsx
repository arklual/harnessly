// The create screen of a video (WP3c builds it): the brief with attachments, formats 16:9 / 9:16 / both, the length
// («Не важно», 15 s, 30 s, 1 min, 3 min), subtitles and the design system chip, as deck-create.tsx.
import type { DesignDraftKey } from '@/next/stores/drafts';
import type { IDesignSystem } from '@/next/features/designly/api';
import type { DesignlyVideo, MachineId } from '@/next/protocol/v2';

/** The draft of the create screen: the brief typed on Designly's start goes with the person here. */
export const VIDEO_NEW_DRAFT: DesignDraftKey = 'design:new-video';

export interface IVideoCreateInput {
  title: string;
  brief: string;
  video: DesignlyVideo;
  /** The machine's design system the video is built on; null for none. */
  designSystem: string | null;
  attachmentIds: string[];
}

export interface IVideoCreateProps {
  machine: MachineId;
  /** The design systems the machine has (the same offer as a site's start). */
  systems: readonly IDesignSystem[];
  onBack: () => void;
  /** Sends the brief; resolves once the runtime made the project, rejects when it did not (the screen stays). */
  onCreate: (input: IVideoCreateInput) => Promise<void>;
}

const VideoCreate = (_props: IVideoCreateProps) => null;

export default VideoCreate;
