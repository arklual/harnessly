// The page of a design that is not there yet (TCK-3156): bars where a page has its bar, its heading, its cards and its
// list, in the viewport the person chose, and a line that says what is going on. It stands in the frame where the page
// will be, and the page takes its place by the crossfade of ui/swap.tsx.
import {
  filesTaken,
  LOAD_STAGE,
  type ILoadProgress,
  type TLoadStage,
} from '@/next/features/designly/site-load';
import { Skeleton } from '@/next/ui/skeleton';
import { t } from '@/next/i18n';

export interface ISiteSkeletonProps {
  stage: TLoadStage;
  progress: ILoadProgress | null;
}

const CARDS = ['a', 'b', 'c', 'd'] as const;
const ROWS = ['a', 'b', 'c', 'd', 'e'] as const;

const statusOf = (stage: TLoadStage, files: number | null): string => {
  if (stage === LOAD_STAGE.slow) return t('next.site.loadSlow');
  if (stage === LOAD_STAGE.resources) {
    return files === null ? t('next.site.loadResources') : t('next.site.loadResourcesN', { n: files });
  }
  return t('next.site.loadOpening');
};

const SiteSkeleton = ({ stage, progress }: ISiteSkeletonProps) => (
  <div className="hx-site-sk">
    <div className="hx-site-sk__page" aria-hidden="true">
      <div className="hx-site-sk__bar">
        <Skeleton className="hx-site-sk__logo" />
        <Skeleton className="hx-site-sk__nav" />
        <Skeleton className="hx-site-sk__nav" />
        <Skeleton className="hx-site-sk__nav" />
        <Skeleton className="hx-site-sk__avatar" />
      </div>
      <Skeleton className="hx-site-sk__title" />
      <div className="hx-site-sk__cards">
        {CARDS.map((id) => (
          <Skeleton key={id} className="hx-site-sk__card" />
        ))}
      </div>
      <Skeleton className="hx-site-sk__chart" />
      <div className="hx-site-sk__rows">
        {ROWS.map((id) => (
          <Skeleton key={id} className="hx-site-sk__row" />
        ))}
      </div>
    </div>
    <div className="hx-site-sk__status" role="status">
      <span className="hx-site-sk__dot" aria-hidden="true" />
      <span key={stage} className="hx-site-sk__text">
        {statusOf(stage, filesTaken(progress))}
      </span>
    </div>
  </div>
);

export default SiteSkeleton;
