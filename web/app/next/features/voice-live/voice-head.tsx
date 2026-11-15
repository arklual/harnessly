// The voice agent's head (the designer's «Человечек harnessly», harnessly design project → mascot/): a small living
// sign at the start of the field's line while the voice is on. One replaceable component: the look may change, the
// states stay (idle, listen, think, speak, barged, error). KIND picks «Головка» (face, the default) or the «h».
import { FIELD_FLOOR, type TFieldFloor } from '@/next/features/voice-live/field';
import '@/next/styles/voice-head.css';

export const HEAD = {
  idle: 'idle',
  listen: 'listen',
  think: 'think',
  speak: 'speak',
  barged: 'barged',
  error: 'error',
} as const;
export type THead = (typeof HEAD)[keyof typeof HEAD];

export const HEAD_KIND = { face: 'face', h: 'h' } as const;
export type THeadKind = (typeof HEAD_KIND)[keyof typeof HEAD_KIND];

const OF_FLOOR: Record<TFieldFloor, THead> = {
  [FIELD_FLOOR.listening]: HEAD.listen,
  [FIELD_FLOOR.starting]: HEAD.idle,
  [FIELD_FLOOR.thinking]: HEAD.think,
  [FIELD_FLOOR.speaking]: HEAD.speak,
  [FIELD_FLOOR.muted]: HEAD.idle,
  [FIELD_FLOOR.failed]: HEAD.error,
};

/** The head's state for the field's floor. */
export const headOf = (floor: TFieldFloor): THead => OF_FLOOR[floor];

const VoiceHead = ({ state, kind = HEAD_KIND.face }: { state: THead; kind?: THeadKind }) => (
  <svg className="hx-head" viewBox="0 0 96 96" data-k={kind} data-s={state} aria-hidden="true">
    <circle className="hx-head__ring" cx="48" cy="48" r="45" />
    <g className="hx-head__who">
      <circle className="hx-head__body" cx="48" cy="48" r="40" />
      <circle className="hx-head__soft" cx="48" cy="48" r="40" />
      <ellipse className="hx-head__shine" cx="33" cy="25" rx="9" ry="5" transform="rotate(-32 33 25)" />
      <g className="hx-head__k hx-head__k--face">
        <ellipse className="hx-head__cheek" cx="25" cy="58" rx="6.5" ry="4.5" />
        <ellipse className="hx-head__cheek" cx="71" cy="58" rx="6.5" ry="4.5" />
        <g className="hx-head__gz">
          <g className="hx-head__eye">
            <rect className="hx-head__iris" x="29" y="31" width="14" height="19" rx="7" />
            <circle className="hx-head__glint" cx="38.5" cy="36.5" r="3" />
          </g>
          <g className="hx-head__eye">
            <rect className="hx-head__iris" x="53" y="31" width="14" height="19" rx="7" />
            <circle className="hx-head__glint" cx="62.5" cy="36.5" r="3" />
          </g>
          <path className="hx-head__smile" d="M38 58Q48 68 58 58" />
          <path className="hx-head__frown" d="M40 66Q48 59 56 66" />
          <ellipse className="hx-head__mo" cx="48" cy="62" rx="6" ry="4.5" />
        </g>
      </g>
      <g className="hx-head__k hx-head__k--h">
        <path className="hx-head__hl" d="M30 20V74M30 52C30 41 38 34 48 34C59 34 66 41 66 52V74" />
        <g className="hx-head__gz">
          <ellipse className="hx-head__cheek" cx="39.5" cy="61" rx="3.2" ry="2.2" />
          <ellipse className="hx-head__cheek" cx="56.5" cy="61" rx="3.2" ry="2.2" />
          <g className="hx-head__eye">
            <rect className="hx-head__iris" x="39" y="44.5" width="7.5" height="10.5" rx="3.75" />
            <circle className="hx-head__glint" cx="44.2" cy="47.6" r="1.5" />
          </g>
          <g className="hx-head__eye">
            <rect className="hx-head__iris" x="49.5" y="44.5" width="7.5" height="10.5" rx="3.75" />
            <circle className="hx-head__glint" cx="54.7" cy="47.6" r="1.5" />
          </g>
          <path className="hx-head__smile" d="M44 59.5Q48 64 52 59.5" />
          <path className="hx-head__frown" d="M44.5 63.5Q48 60 51.5 63.5" />
          <ellipse className="hx-head__mo" cx="48" cy="61.5" rx="3.2" ry="2.4" />
        </g>
      </g>
    </g>
  </svg>
);

export default VoiceHead;
