// Tasks, merge requests and files that the agent's text names become chips in place (Sergey's decision: marks in the
// text, no link cards). This finds them in plain text; markdown links become link chips in markdown.tsx.
import { appConfig } from '@/platform/config';
import type { RefInfo, RefKind } from '@/next/features/chat/types';

/** A merge request may carry the project the text names before it («harnessly !80»): hint, as written. */
export type TSegment = { text: string } | { ref: RefKind; label: string; hint?: string };

// `!123` is a GitLab merge request; a path has a slash and an extension (web/app/next/feed.tsx, feed.tsx:12 is a file
// only with a slash before it, so plain words with dots stay text).
const MR = String.raw`(?<![\w/!])![0-9]{1,6}\b`;
const FILE = String.raw`(?<![\w/.:-])(?:[\w@.-]+/)+[\w@-]+(?:\.[\w-]+)+(?::\d+)?`;

let cached: { source: string; re: RegExp } | null = null;

const pattern = (): RegExp => {
  const task = appConfig().taskKeyPattern;
  if (cached?.source === task) return cached.re;
  // Named: the tracker's pattern may hold groups of its own ((TCK|EXP)-\d+), which would shift numbered ones.
  const re = new RegExp(String.raw`(?<task>\b(?:${task})\b)|(?<mr>${MR})|(?<file>${FILE})`, 'g');
  cached = { source: task, re };
  return re;
};

// The project in front of a merge request: a word or a path of words, one space, then `!N`. The runtime decides whether
// it names a project (a word of the sentence names none, and is dropped there); here it is only what stands before.
const HINT_LENGTH = 100;
const HINT = /(?:^|[^\w./-])(\w[\w.-]*(?:\/[\w.-]+)*) $/;
const HINT_WHOLE = /^\w[\w.-]*(?:\/[\w.-]+)*$/;

// A word that ends a sentence («harnessly. !5») names nothing.
const cleanHint = (word: string): string | null =>
  word.length <= HINT_LENGTH && !/[.-]$/.test(word) ? word : null;

/** The word before a merge request: in the text before it, or, when only a space stands before it, the code or the
 *  emphasis right ahead (`harnessly` !80), which is `lead`. */
const hintBefore = (before: string, lead: string): string | null => {
  if (before === ' ' && HINT_WHOLE.test(lead)) return cleanHint(lead);
  const found = HINT.exec(before);
  return found?.[1] ? cleanHint(found[1]) : null;
};

/** Splits plain text into text and references, in order; lead is the text of the code or emphasis just before it. */
export const splitRefs = (text: string, lead = ''): TSegment[] => {
  const re = pattern();
  const out: TSegment[] = [];
  let last = 0;
  re.lastIndex = 0;
  for (let match = re.exec(text); match; match = re.exec(text)) {
    if (match.index > last) out.push({ text: text.slice(last, match.index) });
    let kind: RefKind = 'file';
    if (match.groups?.task) kind = 'task';
    else if (match.groups?.mr) kind = 'mr';
    const hint = kind === 'mr' ? hintBefore(text.slice(0, match.index), lead) : null;
    out.push(hint ? { ref: kind, label: match[0], hint } : { ref: kind, label: match[0] });
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
};

/** What a chip knows when the page has nothing more about it. */
export const bareRef = (kind: RefKind, label: string): RefInfo => ({
  kind,
  label,
  title: null,
  status: null,
  tone: null,
  meta: null,
});
