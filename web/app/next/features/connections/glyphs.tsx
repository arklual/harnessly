// A product's mark on the Connections page: its logo in white on the product's own colour (styles/connections.css,
// .hx-conn-glyph[data-kind]); a product with no logo in brand-marks.ts keeps its letters on that colour.
import { BRAND_PATH, type TBrand } from '@/next/features/connections/brand-marks';
import { isKnownKind, type TKind } from '@/next/features/connections/model';

const BrandMark = ({ brand }: { brand: TBrand }) => (
  <svg className="hx-conn-glyph__logo" viewBox="0 0 24 24" fill="currentColor" focusable="false">
    <path d={BRAND_PATH[brand]} />
  </svg>
);

const isBrand = (id: string): id is TBrand => Object.hasOwn(BRAND_PATH, id);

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

const KindMark = ({ kind }: { kind: string }) => {
  if (isBrand(kind)) return <BrandMark brand={kind} />;
  return isKnownKind(kind) ? MARK[kind] : kind.slice(0, 1).toUpperCase();
};

interface IGlyphProps {
  kind: string;
  size?: 'sm' | 'md';
}

const ProductGlyph = ({ kind, size = 'md' }: IGlyphProps) => (
  <span className="hx-conn-glyph" data-kind={kind} data-size={size} aria-hidden="true">
    <KindMark kind={kind} />
  </span>
);

export default ProductGlyph;

/** The catalog's MCP servers (mcpconn's catalog ids); a server of the person's own gets its name's first letter. */
const MCP_MARK = {
  atlassian: 'A',
  linear: 'L',
  notion: 'N',
  sentry: 'S',
  github: 'GH',
  asana: 'As',
  stripe: 'S',
  vercel: 'V',
  supabase: 'Sb',
  'cloudflare-docs': 'Cf',
  context7: 'C7',
  huggingface: 'HF',
  figma: 'F',
  intercom: 'I',
  monday: 'M',
  webflow: 'W',
  paypal: 'PP',
  square: 'Sq',
} as const;
type TMcpMarked = keyof typeof MCP_MARK;

const isMarked = (id: string): id is TMcpMarked => Object.hasOwn(MCP_MARK, id);

interface IMcpGlyphProps {
  /** The catalog id; empty for a server of the person's own. */
  id: string;
  name: string;
  size?: 'sm' | 'md';
}

/** Catalog servers whose logo has another key in brand-marks.ts. */
const MCP_BRAND: Readonly<Record<string, TBrand>> = { 'cloudflare-docs': 'cloudflare' };

const mcpBrand = (id: string): TBrand | null => {
  if (Object.hasOwn(MCP_BRAND, id)) return MCP_BRAND[id];
  return isBrand(id) ? id : null;
};

const McpMark = ({ id, name }: { id: string; name: string }) => {
  const brand = mcpBrand(id);
  if (brand !== null) return <BrandMark brand={brand} />;
  return isMarked(id) ? MCP_MARK[id] : name.trim().slice(0, 1).toUpperCase();
};

/** An MCP server's mark: the catalog's logo (or letters) on the product's colour (.hx-conn-glyph[data-mcp]), else a
 *  neutral tile with the name's first letter. */
export const McpGlyph = ({ id, name, size = 'md' }: IMcpGlyphProps) => (
  <span className="hx-conn-glyph" data-mcp={id === '' ? undefined : id} data-size={size} aria-hidden="true">
    <McpMark id={id} name={name} />
  </span>
);
