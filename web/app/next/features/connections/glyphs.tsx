// A product's mark on the Connections page: a letter mark in the product's own colour (styles/connections.css,
// .hx-conn-glyph[data-kind]). No vendor logos are drawn: the colour and the letters are enough to tell them apart.
import { isKnownKind, type TKind } from '@/next/features/connections/model';

const MARK = {
  jira: 'J',
  confluence: 'C',
  youtrack: 'YT',
  linear: 'L',
  gitlab: 'GL',
  github: 'GH',
  gitea: 'Gt',
  bitbucket: 'Bb',
  redmine: 'R',
  'yandex-tracker': 'Y',
  'azure-devops': 'Az',
  notion: 'N',
  mediawiki: 'W',
  outline: 'O',
  bookstack: 'B',
  wikijs: 'Wj',
} as const satisfies Record<TKind, string>;

interface IGlyphProps {
  kind: string;
  size?: 'sm' | 'md';
}

const ProductGlyph = ({ kind, size = 'md' }: IGlyphProps) => (
  <span className="hx-conn-glyph" data-kind={kind} data-size={size} aria-hidden="true">
    {isKnownKind(kind) ? MARK[kind] : kind.slice(0, 1).toUpperCase()}
  </span>
);

export default ProductGlyph;
