// The designs at work, for the sidebar under «Sinopia Design»: the ones a chat worked on (in its folder or touching its
// files), the pinned ones first, then the latest changed. Pure: the sidebar's hook reads the library and asks this.
import type { IDesign } from '@/next/features/designly/api';
import type { DesignKind } from '@/next/protocol/v2';

export interface IWorkingDesign {
  id: string;
  title: string;
  kind: DesignKind;
}

export const workingDesigns = (designs: readonly IDesign[]): IWorkingDesign[] =>
  designs
    .filter((d) => d.convs.length > 0 || (d.touchedBy?.length ?? 0) > 0)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt)
    .map(({ id, title, kind }) => ({ id, title, kind }));
