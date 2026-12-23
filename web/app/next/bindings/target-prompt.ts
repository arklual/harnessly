// Precomputed global target task suggestion for an empty new chat (HRN-2242).
// Fetches top ranked Metis candidates from /api/prompt-suggestions/target and wires Tab/Esc/submit telemetry.
import { useEffect, useMemo, useState } from 'react';
import { createKeyedStore, useKey } from '@/next/core/store';
import type { IComposerSuggestion } from '@/next/features/composer/suggestion';
import {
  fetchTargetSuggestions,
  markSuggestionDismissed,
  markSuggestionTaken,
  reportPromptSubmitted,
  trackSuggestionShown,
  updateSuggestionVisibility,
  type ITargetSuggestionItem,
} from '@/next/bindings/prompt-telemetry';

export const NEW_CHAT_SCOPE = 'new_chat';

const dismissedStore = createKeyedStore<string, true>();

export const useTargetPrompt = (params: {
  enabled: boolean;
  projectId?: string | null;
  cwd?: string | null;
  machineId?: string | null;
}): IComposerSuggestion | null => {
  const { enabled, projectId, cwd, machineId } = params;
  const [item, setItem] = useState<ITargetSuggestionItem | null>(null);

  useEffect(() => {
    if (!enabled) return undefined;
    const ctrl = new AbortController();
    void fetchTargetSuggestions({ projectId, cwd, limit: 1, signal: ctrl.signal }).then((items) => {
      if (ctrl.signal.aborted) return;
      setItem(items[0] ?? null);
    });
    return () => ctrl.abort();
  }, [enabled, projectId, cwd]);

  const dismissed = useKey(dismissedStore, item?.id ?? null) === true;
  const active = enabled && item !== null && !dismissed ? item : null;

  useEffect(() => {
    if (!active) return undefined;
    trackSuggestionShown(NEW_CHAT_SCOPE, {
      id: active.id,
      surface: 'new_chat',
      machineId: machineId ?? undefined,
      projectId: projectId ?? undefined,
      source: active.source,
      sourceRef: active.sourceRef,
      suggestedText: active.text,
      confidence: active.confidence,
      safetyClass: active.safetyClass,
      generatedAt: active.updatedAt || Date.now(),
    });
    const onVis = () => updateSuggestionVisibility(NEW_CHAT_SCOPE, document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', onVis);
    return () => {
      updateSuggestionVisibility(NEW_CHAT_SCOPE, false);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [active, machineId, projectId]);

  return useMemo(() => {
    if (!active) return null;
    const id = active.id;
    return {
      key: id,
      text: active.text,
      onDone: () => dismissedStore.set(id, true),
      onTake: () => markSuggestionTaken(NEW_CHAT_SCOPE),
      onDismiss: () => markSuggestionDismissed(NEW_CHAT_SCOPE),
    };
  }, [active]);
};

export const reportNewChatPromptSent = (actualText: string, conversationId?: string): void => {
  reportPromptSubmitted(NEW_CHAT_SCOPE, actualText, conversationId);
};

export const forgetTargetPrompts = (): void => {
  for (const key of [...dismissedStore.keys()]) dismissedStore.delete(key);
};
