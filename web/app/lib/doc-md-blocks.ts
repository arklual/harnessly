// The blocks of a Markdown document with their place in the source, so a block the person double-clicked on the
// rendered page can be edited as Markdown: the page tells the block's visible text, the source is searched for the block
// whose text, with the Markdown marks taken away, is the same. Only the block's own lines are replaced on save.

export interface IMdBlock {
  /** Offsets in the source: `source.slice(start, end)` is the block, without its trailing line break. */
  start: number;
  end: number;
  /** What the block reads as on the page: no marks, whitespace collapsed, lower case. Empty for a rule. */
  text: string;
}

const FENCE = /^\s{0,3}(`{3,}|~{3,})/;
const HEADING = /^\s{0,3}#{1,6}(\s|$)/;
const ITEM = /^\s*(?:[-*+]|\d{1,9}[.)])\s+/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const TABLE = /^\s*\|/;
const BLANK = /^\s*$/;

/** The visible text of Markdown, as the browser's textContent of its HTML reads, normalized for comparison. */
export const plainText = (markdown: string): string =>
  markdown
    .split('\n')
    .filter((line) => !FENCE.test(line) && !/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line))
    .map((line) =>
      line
        .replace(/^\s{0,3}#{1,6}\s+/, '')
        .replace(/\s+#+\s*$/, '')
        .replace(/^\s*(?:>\s?)+/, '')
        .replace(ITEM, '')
        .replace(/^\[[ xX]\]\s+/, ''),
    )
    .join(' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\[[^\]]*\]/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\|/g, ' ')
    .replace(/(\*\*|__|~~|`+)/g, '')
    .replace(/(^|[\s(])[*_](?=\S)|(?<=\S)[*_](?=$|[\s.,;:!?)])/g, '$1')
    .replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, '$1')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** The page's text of a block, normalized the same way. */
export const normalizeShown = (text: string): string => text.replace(/\s+/g, ' ').trim().toLowerCase();

interface ILine {
  text: string;
  start: number;
  end: number;
}

const linesOf = (source: string): ILine[] => {
  const lines: ILine[] = [];
  let at = 0;
  for (const text of source.split('\n')) {
    lines.push({ text, start: at, end: at + text.length });
    at += text.length + 1;
  }
  return lines;
};

/** Paragraphs, headings, list items (each its own block), tables, quotes and fenced code, in order. */
export const mdBlocks = (source: string): IMdBlock[] => {
  const lines = linesOf(source);
  const blocks: IMdBlock[] = [];
  let open: { first: number; last: number; kind: 'para' | 'item' | 'table' } | null = null;

  const close = () => {
    if (!open) return;
    const start = lines[open.first].start;
    const end = lines[open.last].end;
    blocks.push({ start, end, text: plainText(source.slice(start, end)) });
    open = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].text;
    const fence = FENCE.exec(line);
    if (fence) {
      close();
      const marker = fence[1];
      let last = i;
      for (let j = i + 1; j < lines.length; j++) {
        last = j;
        if (lines[j].text.trim().startsWith(marker)) break;
      }
      const start = lines[i].start;
      const end = lines[last].end;
      const code = lines
        .slice(i + 1, last)
        .map((l) => l.text)
        .join(' ');
      blocks.push({ start, end, text: normalizeShown(code) });
      i = last;
      continue;
    }
    if (BLANK.test(line)) {
      close();
      continue;
    }
    if (RULE.test(line) && !(open && open.kind === 'para' && /^\s*-+\s*$/.test(line))) {
      close();
      blocks.push({ start: lines[i].start, end: lines[i].end, text: '' });
      continue;
    }
    if (HEADING.test(line)) {
      close();
      blocks.push({ start: lines[i].start, end: lines[i].end, text: plainText(line) });
      continue;
    }
    if (TABLE.test(line)) {
      if (open?.kind !== 'table') close();
      open = open ?? { first: i, last: i, kind: 'table' };
      open.last = i;
      continue;
    }
    if (ITEM.test(line)) {
      close();
      open = { first: i, last: i, kind: 'item' };
      continue;
    }
    if (open?.kind === 'table') close();
    if (open) open.last = i;
    else open = { first: i, last: i, kind: 'para' };
  }
  close();
  return blocks;
};

const words = (text: string): Set<string> => new Set(text.split(' ').filter((word) => word.length > 1));

const dice = (a: string, b: string): number => {
  const left = words(a);
  const right = words(b);
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared++;
  return (2 * shared) / (left.size + right.size);
};

const MIN_CONTAINED = 8;
const MIN_DICE = 0.6;

/** The block whose text is the shown text; failing that, the closest one that contains it or is contained, then by words. */
export const findBlock = (blocks: readonly IMdBlock[], shown: string): IMdBlock | null => {
  const target = normalizeShown(shown);
  if (!target) return null;
  const candidates = blocks.filter((block) => block.text);
  const exact = candidates.find((block) => block.text === target);
  if (exact) return exact;
  let best: IMdBlock | null = null;
  let bestScore = 0;
  for (const block of candidates) {
    const shorter = Math.min(block.text.length, target.length);
    const contained =
      shorter >= MIN_CONTAINED && (block.text.includes(target) || target.includes(block.text));
    const score = contained
      ? 1 + shorter / Math.max(block.text.length, target.length)
      : dice(block.text, target);
    if (score > bestScore) {
      best = block;
      bestScore = score;
    }
  }
  return bestScore >= MIN_DICE ? best : null;
};

/** The source with one block replaced by new Markdown. */
export const replaceBlock = (source: string, block: Pick<IMdBlock, 'start' | 'end'>, next: string): string =>
  `${source.slice(0, block.start)}${next}${source.slice(block.end)}`;
