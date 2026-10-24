// The agent's markdown (lazy chunk with react-markdown and remark-gfm, spec §6): paragraphs, lists, headings, code
// with a copy button, tables, and references turned into chips in place. Raw HTML is never rendered.
import type { Parent, PhrasingContent, Root, RootContent, Text } from 'mdast';
import { useState, type ReactElement, type ReactNode } from 'react';
import renderTree, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { splitRefs } from '@/next/features/chat/refs';
import RefChip from '@/next/features/chat/ref-chip';
import type { RefKind } from '@/next/features/chat/types';
import Icon from '@/next/ui/icon';
import { t } from '@/next/i18n';

const REF_TAG = 'hx-ref';

/** The words of the code or the emphasis a text node follows: «`harnessly` !80» names its project in the code. */
const leadOf = (node: RootContent | undefined): string => {
  if (node?.type === 'inlineCode') return node.value;
  if ((node?.type === 'strong' || node?.type === 'emphasis') && node.children.length === 1) {
    const only = node.children[0];
    return only?.type === 'text' ? only.value : '';
  }
  return '';
};

/** A remark step: plain text outside code and links splits into text and reference nodes. */
const remarkRefs = () => (tree: Root) => {
  const walk = (node: Parent) => {
    const next: RootContent[] = [];
    const children = node.children as RootContent[];
    for (const [index, child] of children.entries()) {
      if (child.type === 'text') {
        for (const part of splitRefs((child as Text).value, leadOf(children[index - 1]))) {
          if ('text' in part) next.push({ type: 'text', value: part.text });
          else
            next.push({
              type: 'text',
              value: part.label,
              data: {
                hName: REF_TAG,
                hProperties: { dataKind: part.ref, dataLabel: part.label, dataHint: part.hint },
              },
            } as Text);
        }
        continue;
      }
      if ('children' in child && child.type !== 'link' && child.type !== 'linkReference')
        walk(child as Parent);
      next.push(child);
    }
    (node as Parent & { children: RootContent[] }).children = next as PhrasingContent[];
  };
  walk(tree);
};

const CODE_FOLD_LINES = 14;

const CodeBlock = ({ lang, text }: { lang: string; text: string }) => {
  const lines = text.replace(/\n$/, '').split('\n');
  const long = lines.length > CODE_FOLD_LINES;
  const [open, setOpen] = useState(!long);
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  };
  const shown = open ? lines : lines.slice(0, CODE_FOLD_LINES);
  return (
    <div className="hx-code" data-collapsed={long ? String(!open) : undefined}>
      <div className="hx-code__head">
        <span>{lang || t('next.code.text')}</span>
        <span className="hx-spacer" />
        <button type="button" className="hx-code__copy" data-copied={copied || undefined} onClick={copy}>
          <Icon name={copied ? 'check' : 'copy'} size="sm" />
          {copied ? t('next.code.copied') : t('next.code.copy')}
        </button>
      </div>
      <div className="hx-code__body">
        {shown.map((line, index) => (
          <div key={index} className="hx-code__line">
            <span className="hx-code__ln">{index + 1}</span>
            <span>{line}</span>
          </div>
        ))}
      </div>
      {long && (
        <button type="button" className="hx-code__more" onClick={() => setOpen((value) => !value)}>
          <Icon name="chevron-down" size="sm" />
          {open ? t('next.code.less') : t('next.code.more', { n: lines.length - CODE_FOLD_LINES })}
        </button>
      )}
    </div>
  );
};

const textOf = (node: ReactNode): string => {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return '';
};

const components = {
  [REF_TAG]: (props: { 'data-kind'?: RefKind; 'data-label'?: string; 'data-hint'?: string }) => (
    <RefChip
      kind={props['data-kind'] ?? 'file'}
      label={props['data-label'] ?? ''}
      hint={props['data-hint'] ?? null}
    />
  ),
  a: ({ href, children }) => (
    <RefChip kind="link" label={href ?? ''} href={href ?? null} text={textOf(children) || href || ''} />
  ),
  pre: ({ node }) => {
    const code = node?.children[0];
    const className = code && 'properties' in code ? String(code.properties.className ?? '') : '';
    const lang = /language-([\w+-]+)/.exec(className)?.[1] ?? '';
    const value =
      code && 'children' in code ? code.children.map((c) => ('value' in c ? c.value : '')).join('') : '';
    return <CodeBlock lang={lang} text={value} />;
  },
  code: ({ children }) => <code className="hx-md__code">{children}</code>,
  table: ({ children }) => (
    <div className="hx-md__table">
      <table>{children}</table>
    </div>
  ),
  img: () => null,
} as Components;

// Parsing is the costly part of a turn: GFM (tables, strikethrough, task lists, autolinks) runs only when the text has
// a hint of it, and the result of a text is kept, so a turn that scrolls back into a long feed does not parse again.
const GFM_HINT = /\||~~|\[[ xX]\]|https?:\/\/|www\./;
const WITH_GFM = [remarkGfm, remarkRefs];
const PLAIN = [remarkRefs];
const KEPT = 400;
const parsed = new Map<string, ReactElement>();

const render = (md: string): ReactElement => {
  const kept = parsed.get(md);
  if (kept) return kept;
  const tree = renderTree({
    children: md,
    remarkPlugins: GFM_HINT.test(md) ? WITH_GFM : PLAIN,
    components,
    skipHtml: true,
  });
  if (parsed.size >= KEPT) parsed.delete(parsed.keys().next().value ?? '');
  parsed.set(md, tree);
  return tree;
};

interface IMarkdownProps {
  md: string;
}

const Markdown = ({ md }: IMarkdownProps) => <div className="hx-md">{render(md)}</div>;

export default Markdown;
