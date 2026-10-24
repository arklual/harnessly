// What a subagent returned, shortened for the feed: its first lines, the rest on a click.

/** The lines of the feed's excerpt. */
export const EXCERPT_LINES = 3;

export interface IExcerpt {
  text: string;
  /** The agent said more than the excerpt shows. */
  more: boolean;
}

/** The first non-empty lines of `text`, as markdown (a fenced block cut open is closed, so it does not eat the page). */
export const excerptOf = (text: string): IExcerpt => {
  const lines = text.split('\n').filter((line) => line.trim() !== '');
  const head = lines.slice(0, EXCERPT_LINES);
  const open = head.filter((line) => line.trimStart().startsWith('```')).length % 2 === 1;
  return { text: (open ? [...head, '```'] : head).join('\n'), more: lines.length > EXCERPT_LINES };
};
