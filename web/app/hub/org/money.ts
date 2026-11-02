// The currency the shown amounts are in. The hub says it in every answer with money (docs/hub/analytics.md): dollars
// while it knows no rate. A screen writes amounts with this symbol, so a dollar is never drawn as a ruble.
import type { Currency } from '../../hub-api/common';

const SYMBOL: Record<Currency['code'], string> = { RUB: '₽', USD: '$' };

let current: Currency['code'] = 'RUB';

export const setShownCurrency = (code: Currency['code']): void => {
  current = code;
};

export const shownSymbol = (): string => SYMBOL[current];

export const inRubles = (): boolean => current === 'RUB';
