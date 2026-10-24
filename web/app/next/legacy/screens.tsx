// The screens of «More» the design names and Legacy already has: the statistics and the efficiency of the agents. They
// come over whole, in a page of the new interface; each loads only when it is opened.
import { lazy, Suspense } from 'react';
import { Delayed, Skeleton } from '@/next/ui/skeleton';

export const LEGACY_SCREEN = { stats: 'stats', efficiency: 'efficiency' } as const;
export type TLegacyScreen = (typeof LEGACY_SCREEN)[keyof typeof LEGACY_SCREEN];

const VIEWS = {
  stats: lazy(() => import('@/components/agents/stats/stats-view')),
  efficiency: lazy(() => import('@/components/agents/efficiency/efficiency-view')),
} as const;

const LegacyScreen = ({ screen }: { screen: TLegacyScreen }) => {
  const View = VIEWS[screen];
  return (
    <section className="hx-lscreen" data-screen={screen}>
      <Suspense
        fallback={
          <Delayed>
            <Skeleton className="hx-lscreen__sk" />
          </Delayed>
        }
      >
        <View />
      </Suspense>
    </section>
  );
};

export default LegacyScreen;
