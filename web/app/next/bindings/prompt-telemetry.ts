// Client-side lifecycle tracker for prompt suggestions (HRN-2244, HRN-2242).
// Records real visibility (shown_at + dwell_ms), Tab/Esc interactions, and counterfactual actual_text
// to this hub installation's /api/prompt-suggestions/events endpoint (best-effort, never blocks typing).
import { platformApi } from '@/platform/config';

export type PromptSurface = 'chat_reply' | 'chat_return' | 'new_chat';

export type PromptOutcome =
  | 'accepted_exact'
  | 'accepted_edited'
  | 'accepted_abandoned'
  | 'dismissed_esc'
  | 'overridden'
  | 'ignored_navigated'
  | 'expired';

export interface ITargetSuggestionItem {
  id: string;
  text: string;
  surface: PromptSurface;
  source: string;
  sourceRef: string;
  confidence: number;
  safetyClass: string;
  projectHint?: string;
  reason?: string;
  updatedAt: number;
}

export interface IPromptEventPayload {
  id: string;
  machineId?: string;
  conversationId?: string;
  turnId?: string;
  projectId?: string;
  surface: PromptSurface;
  source?: string;
  provider?: string;
  model?: string;
  sourceRef?: string;
  suggestedText?: string;
  actualText?: string;
  confidence?: number;
  safetyClass?: string;
  skipReason?: string;
  outcome?: PromptOutcome;
  dwellMs?: number;
  timeToActionMs?: number;
  editRatio?: number;
  generatedAt?: number;
  shownAt?: number;
  resolvedAt?: number;
}

interface IActiveSuggestion {
  id: string;
  surface: PromptSurface;
  machineId?: string;
  conversationId?: string;
  turnId?: string;
  projectId?: string;
  source?: string;
  provider?: string;
  model?: string;
  sourceRef?: string;
  suggestedText: string;
  confidence?: number;
  safetyClass?: string;
  generatedAt: number;
  shownAt: number;
  visibleSince: number | null;
  dwellMs: number;
  takenAt: number | null;
  resolved: boolean;
}

const activeByScope = new Map<string, IActiveSuggestion>();

const canFetch = (): boolean => typeof fetch === 'function';

export const postPromptEvent = (payload: IPromptEventPayload): void => {
  if (!canFetch() || !payload.id) return;
  try {
    void fetch(`${platformApi()}/api/prompt-suggestions/events`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    /* best-effort telemetry */
  }
};

export const fetchTargetSuggestions = async (params: {
  conversationId?: string | null;
  projectId?: string | null;
  cwd?: string | null;
  limit?: number;
  signal?: AbortSignal;
}): Promise<ITargetSuggestionItem[]> => {
  if (!canFetch()) return [];
  const q = new URLSearchParams();
  if (params.conversationId) q.set('conversationId', params.conversationId);
  if (params.projectId) q.set('projectId', params.projectId);
  if (params.cwd) q.set('cwd', params.cwd);
  if (params.limit) q.set('limit', String(params.limit));
  const suffix = q.toString();
  try {
    const res = await fetch(`${platformApi()}/api/prompt-suggestions/target${suffix ? `?${suffix}` : ''}`, {
      method: 'GET',
      credentials: 'same-origin',
      signal: params.signal,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { items?: ITargetSuggestionItem[] };
    return Array.isArray(data.items) ? data.items : [];
  } catch {
    return [];
  }
};

const flushDwell = (s: IActiveSuggestion, now: number): number => {
  if (s.visibleSince !== null) {
    s.dwellMs += Math.max(0, now - s.visibleSince);
    s.visibleSince = document.visibilityState === 'visible' ? now : null;
  }
  return s.dwellMs;
};

/** Starts tracking a displayed suggestion for a scope (conversation id or 'new_chat'). */
export const trackSuggestionShown = (
  scope: string,
  meta: Omit<IActiveSuggestion, 'shownAt' | 'visibleSince' | 'dwellMs' | 'takenAt' | 'resolved'>,
): void => {
  const prev = activeByScope.get(scope);
  if (prev && prev.id === meta.id) return;
  const now = Date.now();
  const visible = typeof document === 'undefined' || document.visibilityState === 'visible';
  const entry: IActiveSuggestion = {
    ...meta,
    shownAt: visible ? now : 0,
    visibleSince: visible ? now : null,
    dwellMs: 0,
    takenAt: null,
    resolved: false,
  };
  activeByScope.set(scope, entry);
  if (visible) {
    postPromptEvent({
      id: entry.id,
      machineId: entry.machineId,
      conversationId: entry.conversationId,
      turnId: entry.turnId,
      projectId: entry.projectId,
      surface: entry.surface,
      source: entry.source,
      provider: entry.provider,
      model: entry.model,
      sourceRef: entry.sourceRef,
      suggestedText: entry.suggestedText,
      confidence: entry.confidence,
      safetyClass: entry.safetyClass,
      generatedAt: entry.generatedAt,
      shownAt: entry.shownAt,
    });
  }
};

export const updateSuggestionVisibility = (scope: string, visible: boolean): void => {
  const entry = activeByScope.get(scope);
  if (!entry || entry.resolved) return;
  const now = Date.now();
  if (visible) {
    if (entry.shownAt === 0) entry.shownAt = now;
    if (entry.visibleSince === null) entry.visibleSince = now;
  } else if (entry.visibleSince !== null) {
    entry.dwellMs += Math.max(0, now - entry.visibleSince);
    entry.visibleSince = null;
  }
};

export const markSuggestionTaken = (scope: string): void => {
  const entry = activeByScope.get(scope);
  if (!entry || entry.resolved) return;
  const now = Date.now();
  flushDwell(entry, now);
  entry.takenAt = now;
};

export const markSuggestionDismissed = (scope: string): void => {
  const entry = activeByScope.get(scope);
  if (!entry || entry.resolved) return;
  const now = Date.now();
  const dwellMs = flushDwell(entry, now);
  entry.resolved = true;
  postPromptEvent({
    id: entry.id,
    machineId: entry.machineId,
    conversationId: entry.conversationId,
    turnId: entry.turnId,
    projectId: entry.projectId,
    surface: entry.surface,
    source: entry.source,
    provider: entry.provider,
    model: entry.model,
    sourceRef: entry.sourceRef,
    suggestedText: entry.suggestedText,
    confidence: entry.confidence,
    safetyClass: entry.safetyClass,
    outcome: 'dismissed_esc',
    dwellMs,
    timeToActionMs: entry.shownAt > 0 ? Math.max(0, now - entry.shownAt) : 0,
    generatedAt: entry.generatedAt,
    shownAt: entry.shownAt,
    resolvedAt: now,
  });
};

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

const computeEditRatio = (suggested: string, actual: string): number => {
  const a = norm(suggested);
  const b = norm(actual);
  if (!a && !b) return 0;
  if (a === b) return 0;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 0;
  // Shared prefix/word overlap approximation for fast client-side edit distance ratio.
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
  return Math.round(Math.max(0, Math.min(1, 1 - prefix / maxLen)) * 100) / 100;
};

/** Resolves the active suggestion for a scope when the user submits a prompt (with counterfactual actualText). */
export const reportPromptSubmitted = (scope: string, actualText: string, conversationId?: string): void => {
  const entry = activeByScope.get(scope);
  if (!entry || entry.resolved) return;
  const now = Date.now();
  const dwellMs = flushDwell(entry, now);
  entry.resolved = true;
  const cleanActual = actualText.trim();
  const ratio = computeEditRatio(entry.suggestedText, cleanActual);
  let outcome: PromptOutcome;
  if (entry.takenAt !== null) {
    if (!cleanActual) outcome = 'accepted_abandoned';
    else outcome = ratio <= 0.05 ? 'accepted_exact' : 'accepted_edited';
  } else {
    outcome = ratio <= 0.05 && cleanActual !== '' ? 'accepted_exact' : 'overridden';
  }
  postPromptEvent({
    id: entry.id,
    machineId: entry.machineId,
    conversationId: conversationId ?? entry.conversationId,
    turnId: entry.turnId,
    projectId: entry.projectId,
    surface: entry.surface,
    source: entry.source,
    provider: entry.provider,
    model: entry.model,
    sourceRef: entry.sourceRef,
    suggestedText: entry.suggestedText,
    actualText: cleanActual.slice(0, 1000),
    confidence: entry.confidence,
    safetyClass: entry.safetyClass,
    outcome,
    dwellMs,
    timeToActionMs: entry.shownAt > 0 ? Math.max(0, (entry.takenAt ?? now) - entry.shownAt) : 0,
    editRatio: ratio,
    generatedAt: entry.generatedAt,
    shownAt: entry.shownAt,
    resolvedAt: now,
  });
  activeByScope.delete(scope);
};

export const forgetPromptTelemetry = (): void => {
  activeByScope.clear();
};
