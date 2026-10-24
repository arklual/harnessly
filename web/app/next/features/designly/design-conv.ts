// Which conversation is a design's chat. A design's folder may hold several conversations (the library's «Продолжить»,
// another tab, an older chat), so the chat is not «the latest one in the folder» on every render: that one changes the
// moment another conversation of the folder moves, and the column would switch under the person. The chat is bound
// once — the one the person was shown first, or the one the design's first message created — and stays bound until it
// is gone from the machine's own list.

export const DESIGN_CONV = {
  /** Not known yet: no binding and no list to choose from. The column shows its skeleton. */
  unknown: 'unknown',
  /** The design has no conversation: the first message creates one. */
  none: 'none',
  conv: 'conv',
} as const;

export interface IDesignConvRow {
  id: string;
  cwd: string;
  lastActivityAt: number;
}

export interface IDesignBinding {
  id: string;
  /** Made here a moment ago: the machine's list may not have it yet, and that does not mean it is gone. */
  fresh: boolean;
}

export type TDesignConv =
  | { k: typeof DESIGN_CONV.unknown }
  | { k: typeof DESIGN_CONV.none }
  /** adopt: the binding is new (chosen from the folder) and is to be kept from now on. */
  | { k: typeof DESIGN_CONV.conv; id: string; adopt: boolean };

/** In the project's folder or under it: the runtime's own rule for the design's conversations. */
export const inFolder = (cwd: string, dir: string): boolean => {
  const root = dir.replace(/\/+$/, '');
  const at = cwd.replace(/\/+$/, '');
  return at === root || at.startsWith(`${root}/`);
};

export interface IPickInput {
  bound: IDesignBinding | null;
  /** The machine's conversations; null until its list (cached or its own) is there. */
  list: readonly IDesignConvRow[] | null;
  /** The list is the machine's own answer, not the one the browser kept: only it can say a conversation is gone. */
  answered: boolean;
  /** The design's folder; null while the library loads. */
  dir: string | null;
  /** The design's first message is making its chat: no other chat of the folder is taken meanwhile. */
  making?: boolean;
}

/** The design's chat as of now (see the head of the file). */
export const pickDesignConv = ({ bound, list, answered, dir, making = false }: IPickInput): TDesignConv => {
  if (bound) {
    const listed = list?.some((c) => c.id === bound.id) ?? false;
    // Kept until the machine itself answers without it: a cached list, a list behind a create, a list not here yet.
    if (listed || bound.fresh || !answered || list === null)
      return { k: DESIGN_CONV.conv, id: bound.id, adopt: false };
  }
  if (making) return { k: DESIGN_CONV.none };
  if (list === null || dir === null) return { k: DESIGN_CONV.unknown };
  let latest: IDesignConvRow | null = null;
  for (const c of list) {
    if (!inFolder(c.cwd, dir)) continue;
    if (!latest || c.lastActivityAt > latest.lastActivityAt) latest = c;
  }
  if (latest) return { k: DESIGN_CONV.conv, id: latest.id, adopt: true };
  // A cached list without the folder's chat is not the machine's word: wait for its own.
  if (!answered) return { k: DESIGN_CONV.unknown };
  return { k: DESIGN_CONV.none };
};

/** The key a design's binding is kept under: a design is per machine. */
export const designKey = (machine: string, design: string): string => `${machine}|${design}`;
