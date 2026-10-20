const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

const STEPS = [
  { below: HOUR, size: MINUTE, unit: 'мин' },
  { below: DAY, size: HOUR, unit: 'ч' },
  { below: WEEK, size: DAY, unit: 'д' },
  { below: MONTH, size: WEEK, unit: 'нед' },
  { below: YEAR, size: MONTH, unit: 'мес' },
  { below: Infinity, size: YEAR, unit: 'г' },
] as const;

/** Age of a conversation for the sidebar column, as in Codex: «сейчас», «8 мин», «3 ч», «1 д», «2 нед». */
export const compactAge = (at: number, now: number): string => {
  const age = Math.max(0, now - at);
  if (age < MINUTE) return 'сейчас';
  const step = STEPS.find((candidate) => age < candidate.below)!;
  return `${Math.floor(age / step.size)} ${step.unit}`;
};

/** Short form of a machine name for the row tag: «Runner 2» → «R2», «dev-department» → «dev». */
export const machineTag = (name: string): string => {
  const words = name.split(/[\s._-]+/).filter(Boolean);
  const digits = words.find((word) => /^\d+$/.test(word));
  if (digits && words[0] !== digits) return `${words[0][0].toUpperCase()}${digits}`;
  return (words[0] ?? name).slice(0, 4);
};
