// What a text answer is when the voice tells it: no code, no markup, not too long.
const RESULT_MAX = 1500;

/** The answer (markdown) as something to say. */
export const spokenResult = (md: string): string => {
  const plain = md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^[#>*\-\s]+/gm, '')
    .replace(/[*_~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > RESULT_MAX ? `${plain.slice(0, RESULT_MAX)}…` : plain;
};
