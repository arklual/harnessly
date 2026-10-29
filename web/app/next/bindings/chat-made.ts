// «Сделано в этом чате» off the runtime: GET …/made asked when the tools home opens and again a second after the chat's
// state moves (the same pace as the plan), again with a growing pause while the runtime still reads the transcript or
// could not answer. Pictures are the snapshot's own. The result is what the block draws and what says which tools
// the chat has content for.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { loadMade } from '@/next/commands/pages';
import { formatAgo } from '@/next/i18n/format';
import { t } from '@/next/i18n';
import { machineApi } from '@/next/core/net/machine';
import { ARTIFACT_KIND, type IArtifactItem } from '@/next/features/artifacts/model';
import { useArtifactMetas } from '@/next/features/artifacts/meta-store';
import type { IMadeCard, IMadePicture } from '@/next/features/pane/made-block';
import {
  aboutOf,
  cachedMade,
  hostOf,
  iconOf,
  kindWord,
  madeKey,
  mergeImages,
  rememberMade,
} from '@/next/features/pane/made-model';
import type { Conversation, MadeItem } from '@/next/protocol/v2';
import { useLinkRestored } from '@/next/stores/connection';
import { useShots, usePictures } from '@/next/stores/conversation';
import { hasFeature } from '@/next/stores/machines';

/** The pause after the chat's state moved before the list is asked again. */
export const MADE_DEBOUNCE_MS = 1000;
/** The pause before asking again of an unfinished or failed answer: it doubles to the longest. */
export const MADE_RETRY_MS = 2000;
export const MADE_RETRY_MAX_MS = 16_000;

export const retryPause = (tries: number): number =>
  Math.min(MADE_RETRY_MS * 2 ** Math.max(0, tries - 1), MADE_RETRY_MAX_MS);

export interface IChatMade {
  pictures: IMadePicture[] | null;
  cards: IMadeCard[] | null;
  /** The pictures, documents and boards, designs the chat holds; null until known. */
  holds: { pictures: boolean; documents: boolean; designs: boolean } | null;
  open: (card: IMadeCard) => MadeItem | undefined;
}

const metaItem = (item: MadeItem): IArtifactItem => ({
  url: item.ref,
  kind: item.kind === 'board' ? ARTIFACT_KIND.board : ARTIFACT_KIND.doc,
  key: null,
  label: null,
  fallback: kindWord(item),
  where: hostOf(item),
  github: false,
  readable: true,
  at: item.at,
});

/**
 * What the chat made. `on` is whether the tools home is on screen: nothing is asked while it is not. A runtime that
 * does not announce the list has made nothing to show, and a failure with nothing known yet is quiet (the block just
 * is not there) while it is asked again.
 */
export const useChatMade = (conv: Conversation, on: boolean): IChatMade => {
  const announced = hasFeature(conv.machineId, 'made');
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const [failedFor, setFailedFor] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const asked = useRef<string | null>(null);
  const tries = useRef(0);
  const restored = useLinkRestored(conv.machineId);
  const moved = `${conv.state.k}|${conv.state.since}|${conv.lastActivityAt}|${attempt}|${restored}`;

  useEffect(() => {
    if (!on || !announced) return;
    let live = true;
    let retry = 0;
    // The first ask of a chat is at once; the later ones follow the state with a pause.
    const wait = asked.current === conv.id ? MADE_DEBOUNCE_MS : 0;
    const timer = window.setTimeout(() => {
      asked.current = conv.id;
      void loadMade(conv.machineId, conv.id).then((res) => {
        if (!live) return;
        if ('ok' in res) {
          rememberMade(conv.id, res.value);
          setFailedFor(null);
          bump();
          tries.current = res.value.complete ? 0 : tries.current + 1;
          if (!res.value.complete)
            retry = window.setTimeout(() => setAttempt((n) => n + 1), retryPause(tries.current));
          return;
        }
        setFailedFor(conv.id);
        tries.current += 1;
        retry = window.setTimeout(() => setAttempt((n) => n + 1), retryPause(tries.current));
      });
    }, wait);
    return () => {
      live = false;
      window.clearTimeout(timer);
      window.clearTimeout(retry);
    };
  }, [on, announced, conv.machineId, conv.id, moved]);

  const made = announced ? cachedMade(conv.id) : null;
  const items = useMemo<MadeItem[] | null>(() => {
    if (!announced) return [];
    if (made) return made.items;
    return failedFor === conv.id ? [] : null;
  }, [announced, made, failedFor, conv.id]);

  const shots = useShots(conv.id);
  const pictureNames = usePictures(conv.id);
  const images = useMemo(
    () => (shots === null || pictureNames === null ? null : mergeImages(shots, pictureNames)),
    [shots, pictureNames],
  );

  const metaItems = useMemo(
    () => (items ?? []).filter((x) => x.kind !== 'design' && x.title === '').map(metaItem),
    [items],
  );
  const metas = useArtifactMetas(conv.machineId, metaItems);
  const titleOf = (item: MadeItem): string => {
    if (item.title !== '') return item.title;
    const found = metaItems.find((x) => x.url === item.ref);
    return (found && metas.of(found).meta?.title) || kindWord(item);
  };

  // When the tools home opened: the pictures' ages are told from it.
  const [now] = useState(Date.now);
  const pictures = useMemo<IMadePicture[] | null>(() => {
    if (images === null) return null;
    return images.map((x) => ({
      id: x.id,
      name: x.name,
      src: machineApi(conv.machineId).http(`/conversations/${conv.id}/shot?id=${encodeURIComponent(x.id)}`),
      caption: x.at === null ? undefined : `${x.agent ?? t('next.shots.byAgent')} · ${formatAgo(x.at, now)}`,
    }));
  }, [images, now, conv.machineId, conv.id]);

  const drawn =
    items === null
      ? null
      : items.map((x) => ({ id: madeKey(x), icon: iconOf(x), title: titleOf(x), about: aboutOf(x) }));
  // The same cards while their words did not change: the block keeps what it shows by identity.
  const sig = drawn === null ? null : JSON.stringify(drawn);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `sig` is `drawn` in words
  const cards = useMemo<IMadeCard[] | null>(() => drawn, [sig]);
  const holds =
    items === null || images === null
      ? null
      : {
          pictures: images.length > 0,
          documents: items.some((x) => x.kind !== 'design'),
          designs: items.some((x) => x.kind === 'design'),
        };
  const open = useCallback((card: IMadeCard) => items?.find((x) => madeKey(x) === card.id), [items]);
  return { pictures, cards, holds, open };
};
