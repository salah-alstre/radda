// Original Radda sticker illustrations (SVG, drawn for this site). Each is a die-cut sticker:
// a white border under a thick ink outline, flat colours and one soft highlight.
import { useId, type ReactNode } from 'react';

const INK = '#1a1f1d';

function Sticker({ children, label, className }: { children: ReactNode; label?: string; className?: string }) {
  const id = 'st' + useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <svg viewBox="0 0 200 200" width="200" height="200" className={'block h-auto w-full ' + (className ?? '')} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <defs>
        <filter id={`${id}s`} x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="6" stdDeviation="6" floodColor="#000" floodOpacity="0.35" />
        </filter>
      </defs>
      <g filter={`url(#${id}s)`}>{children}</g>
    </svg>
  );
}

/** White die-cut border: the same shape drawn wider in white beneath the art. */
const Cut = ({ d, w = 16 }: { d: string; w?: number }) => <path d={d} fill="#fff" stroke="#fff" strokeWidth={w} strokeLinejoin="round" />;

const FACE = 'M100 22a78 78 0 1 1 0 156a78 78 0 1 1 0-156z';

export function LaughSticker(p: { label?: string; className?: string }) {
  return (
    <Sticker {...p}>
      <Cut d={FACE} w={18} />
      <path d={FACE} fill="#ffd23f" stroke={INK} strokeWidth="6" />
      <ellipse cx="70" cy="58" rx="16" ry="9" fill="#fff" opacity=".45" transform="rotate(-30 70 58)" />
      <path d="M58 88q12-16 24 0M118 88q12-16 24 0" fill="none" stroke={INK} strokeWidth="6" strokeLinecap="round" />
      <path d="M56 104q44 8 88 0q-6 44-44 46q-38-2-44-46z" fill="#6b1f1f" stroke={INK} strokeWidth="6" strokeLinejoin="round" />
      <path d="M78 134q22 18 44 0q-10 14-22 14t-22-14z" fill="#ff7b8a" />
      <path d="M40 92q-8 14 0 24q10-6 4-20zM160 92q8 14 0 24q-10-6-4-20z" fill="#5ec8ff" stroke={INK} strokeWidth="4" />
    </Sticker>
  );
}

export function BubbleSticker(p: { label?: string; className?: string }) {
  const d = 'M58 36h84a32 32 0 0 1 32 32v46a32 32 0 0 1-32 32H92l-30 24v-24.6A32 32 0 0 1 26 114V68a32 32 0 0 1 32-32z';
  return (
    <Sticker {...p}>
      <Cut d={d} />
      <path d={d} fill="#3ee0a6" stroke={INK} strokeWidth="6" strokeLinejoin="round" />
      <ellipse cx="56" cy="58" rx="12" ry="6" fill="#fff" opacity=".5" transform="rotate(-25 56 58)" />
      <circle cx="76" cy="84" r="9" fill={INK} />
      <circle cx="124" cy="84" r="9" fill={INK} />
      <circle cx="79" cy="81" r="3" fill="#fff" />
      <circle cx="127" cy="81" r="3" fill="#fff" />
      <path d="M84 104q16 22 32 0z" fill="#6b1f1f" stroke={INK} strokeWidth="5" strokeLinejoin="round" />
      <g fill="none" stroke={INK} strokeWidth="5" strokeLinecap="round">
        <path d="M178 70q12 22 0 44" />
        <path d="M190 58q20 34 0 68" opacity=".55" />
      </g>
    </Sticker>
  );
}

export function CatSticker(p: { label?: string; className?: string }) {
  const head = 'M30 78L40 22L82 52Q100 46 118 52L160 22L170 78Q186 110 168 140Q140 176 100 176Q60 176 32 140Q14 110 30 78z';
  return (
    <Sticker {...p}>
      <Cut d={head} />
      <path d={head} fill="#ff9f43" stroke={INK} strokeWidth="6" strokeLinejoin="round" />
      <path d="M46 62L50 38L70 54zM154 62L150 38L130 54z" fill="#ffc2d1" />
      <path d="M100 56v18M84 58l3 14M116 58l-3 14" stroke="#d9741c" strokeWidth="5" strokeLinecap="round" />
      <path d="M58 100q12-14 24 0M118 100q12-14 24 0" fill="none" stroke={INK} strokeWidth="6" strokeLinecap="round" />
      <path d="M92 114h16l-8 9z" fill="#ff7b9c" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      <path d="M80 130q20-3 40 0q-4 30-20 30t-20-30z" fill="#6b1f1f" stroke={INK} strokeWidth="5" strokeLinejoin="round" />
      <path d="M64 124l-40-8M64 134l-40 6M136 124l40-8M136 134l40 6" stroke={INK} strokeWidth="4" strokeLinecap="round" />
    </Sticker>
  );
}

export function HeartSticker(p: { label?: string; className?: string }) {
  const d = 'M100 172C30 128 18 92 28 64C40 30 82 26 100 56C118 26 160 30 172 64C182 92 170 128 100 172z';
  return (
    <Sticker {...p}>
      <Cut d={d} />
      <path d={d} fill="#ff5f84" stroke={INK} strokeWidth="6" strokeLinejoin="round" />
      <ellipse cx="56" cy="64" rx="14" ry="8" fill="#fff" opacity=".45" transform="rotate(-35 56 64)" />
      <circle cx="78" cy="96" r="7" fill={INK} />
      <circle cx="122" cy="96" r="7" fill={INK} />
      <path d="M84 116q16 16 32 0" fill="none" stroke={INK} strokeWidth="6" strokeLinecap="round" />
      <ellipse cx="62" cy="112" rx="10" ry="6" fill="#ff9db4" />
      <ellipse cx="138" cy="112" rx="10" ry="6" fill="#ff9db4" />
      <path d="M170 24l4 10l10 4l-10 4l-4 10l-4-10l-10-4l10-4z" fill="#ffd23f" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
    </Sticker>
  );
}

export function WowSticker({ text, ...p }: { text: string; label?: string; className?: string }) {
  const pts: string[] = [];
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2 - Math.PI / 2;
    const r = k % 2 ? 66 : 88;
    pts.push(`${(100 + Math.cos(a) * r).toFixed(1)},${(100 + Math.sin(a) * r * 0.86).toFixed(1)}`);
  }
  const d = `M${pts.join('L')}z`;
  return (
    <Sticker {...p}>
      <Cut d={d} w={14} />
      <path d={d} fill="#7c5cff" stroke={INK} strokeWidth="6" strokeLinejoin="round" />
      <text x="100" y="114" textAnchor="middle" fontFamily="Lalezar, Bangers, sans-serif" fontSize="46" fill="#ffd23f" stroke={INK} strokeWidth="5" paintOrder="stroke" direction="rtl">
        {text}
      </text>
    </Sticker>
  );
}

/** The sticker set used across the home page, with the built-in effect each one plays. */
export const HERO_STICKERS = [
  { id: 'laugh', Art: LaughSticker, effect: 'boing', ar: 'ملصق ضحك', en: 'Laughing sticker' },
  { id: 'bubble', Art: BubbleSticker, effect: 'pop', ar: 'ملصق فقاعة ردّة', en: 'Radda bubble sticker' },
  { id: 'cat', Art: CatSticker, effect: 'meow', ar: 'ملصق قطّ', en: 'Cat sticker' },
  { id: 'heart', Art: HeartSticker, effect: 'bell', ar: 'ملصق قلب', en: 'Heart sticker' },
] as const;
