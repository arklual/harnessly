const pad2 = (n: number) => String(n).padStart(2, '0');

export const formatClock = (ms: number): string => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${m}:${pad2(s)}`;
};

export const formatSpan = (ms: number): string => {
  const total = Math.max(1, Math.round(ms / 1000));
  if (total < 60) return `${total} с`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes} мин`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h} ч ${m} мин` : `${h} ч`;
};

export const pluralRu = (n: number, forms: readonly [string, string, string]): string => {
  const abs = Math.abs(n);
  const last = abs % 10;
  const lastTwo = abs % 100;
  const form =
    lastTwo >= 11 && lastTwo <= 14
      ? forms[2]
      : last === 1
        ? forms[0]
        : last >= 2 && last <= 4
          ? forms[1]
          : forms[2];
  return `${n} ${form}`;
};

const ACTION_FORMS = ['действие', 'действия', 'действий'] as const;

/** The folded turn's one line: «Поработал 2 мин · 14 действий», or «Остановлено через …» for a stopped one. */
export const workedLabel = (ms: number, actions: number, interrupted: boolean): string => {
  const head = `${interrupted ? 'Остановлено через' : 'Поработал'} ${formatSpan(ms)}`;
  return actions > 0 ? `${head} · ${pluralRu(actions, ACTION_FORMS)}` : head;
};
