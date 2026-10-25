// The agent's text in the feed. Markdown arrives in its own chunk; until it does, the same text shows as plain
// paragraphs in the same box, so nothing jumps or spins while it loads.
import { lazy, memo, Suspense } from 'react';

const Markdown = lazy(() => import('@/next/features/chat/markdown'));

const Plain = ({ md }: { md: string }) => (
  <div className="hx-md" data-plain="true">
    {md.split(/\n{2,}/).map((part, index) => (
      <p key={index}>{part}</p>
    ))}
  </div>
);

/** `paths`: paths in inline code open as files, for another agent's report. */
const Md = ({ md, paths = false }: { md: string; paths?: boolean }) => (
  <Suspense fallback={<Plain md={md} />}>
    <Markdown md={md} paths={paths} />
  </Suspense>
);

export default memo(Md);
