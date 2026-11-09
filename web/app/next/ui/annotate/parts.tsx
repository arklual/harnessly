// The soft plate with the words annotated, worn by the card of a block on a design's page (features/designly/site-notes.tsx).
import '@/next/styles/annotate.css';

export const clipQuote = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1).trim()}…` : text;

/** The words annotated: a soft plate with an accent edge, one or two lines, the rest cut off. */
export const AnnotateQuote = ({ text, lead }: { text: string; lead?: string }) => (
  <div className="hx-annot__quote" title={text}>
    {lead && <span className="hx-annot__lead">{lead}</span>}
    <span className="hx-annot__words">{text}</span>
  </div>
);
