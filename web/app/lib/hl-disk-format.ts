/** TCK-2715. Sizes and speeds of the «Диск» tab as a person reads them. */

const UNITS = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'] as const;
const STEP = 1024;

const fractionDigits = (value: number, unit: number): number => {
  if (unit === 0 || value >= 100) return 0;
  return value >= 10 ? 1 : 2;
};

export const formatBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  let value = bytes;
  let unit = 0;
  while (value >= STEP && unit < UNITS.length - 1) {
    value /= STEP;
    unit += 1;
  }
  return `${value.toFixed(fractionDigits(value, unit)).replace('.', ',')} ${UNITS[unit]}`;
};

export const formatSpeed = (bytesPerSecond: number): string => `${formatBytes(bytesPerSecond)}/с`;

/** `a/b` + `c` → `a/b/c`; an empty side is the root of the disk. */
export const joinDiskPath = (base: string, name: string): string => [base, name].filter(Boolean).join('/');
