/** A failure of the org API, shown as it is (no fallback hides it). */
export class OrgApiError extends Error {
  readonly code: 'forbidden' | 'not_found' | 'not_ready' | 'network' | 'invalid_request' | 'internal';
  constructor(code: OrgApiError['code'], message: string) {
    super(message);
    this.name = 'OrgApiError';
    this.code = code;
  }
}

export const orgErrorText = (e: unknown): string => {
  if (e instanceof OrgApiError) {
    if (e.code === 'forbidden') return 'У вашей роли нет доступа к этому.';
    if (e.code === 'not_found') return 'Такого нет.';
    if (e.code === 'not_ready') return 'Живые данные хаба ещё не подключены.';
    if (e.code === 'network') return 'Нет связи с хабом.';
  }
  return e instanceof Error && e.message ? e.message : 'Не получилось. Попробуйте ещё раз.';
};
