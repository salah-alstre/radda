import { effectPcm } from './effects';
import { newId } from './id';
import { SAMPLE_RATE, type AudioClip, type AudioTrack, type Caption, type EditState, type VoiceFx } from './types';

// Original, editable starting points. All art is drawn here with canvas paths (no emoji glyphs,
// no outside images) and every sound comes from the built-in synthesised effects, so templates
// work offline and look the same on every device. A template becomes a normal project: the
// art is a PNG layer and every caption/sound stays editable.

export type TemplateId = 'funny' | 'gaming' | 'meme' | 'captions' | 'birthday' | 'angry' | 'laughing' | 'reaction' | 'shock' | 'cat' | 'chick' | 'trophy';
export type TemplateCategory = 'funny' | 'reactions' | 'gaming' | 'memes' | 'animals' | 'celebration';
export const CATEGORIES: TemplateCategory[] = ['funny', 'reactions', 'gaming', 'memes', 'animals', 'celebration'];

export interface TemplateSound {
  effect: string;
  offset: number;
  volume?: number;
  pitch?: number;
  voice?: VoiceFx[];
}

export interface Template {
  id: TemplateId;
  category: TemplateCategory;
  nameAr: string;
  nameEn: string;
  draw: (ctx: CanvasRenderingContext2D) => void;
  captions: (lang: 'ar' | 'en') => Omit<Caption, 'id'>[];
  /** The first sound is the main sound; the rest become layers. */
  sounds: TemplateSound[];
  matte?: string;
}

const S = 512;
const INK = '#1f2421';
const TAU = Math.PI * 2;

function path(ctx: CanvasRenderingContext2D, fill: string | null, stroke = INK, width = 12) {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke && width) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}
const circle = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number) => {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
};
const line = (ctx: CanvasRenderingContext2D, pts: number[], width = 12, color = INK) => {
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  path(ctx, null, color, width);
};
function face(ctx: CanvasRenderingContext2D, fill: string, cy = 280, r = 170) {
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  ctx.beginPath();
  ctx.ellipse(256, cy + r + 22, r * 0.7, 16, 0, 0, TAU);
  ctx.fill();
  circle(ctx, 256, cy, r);
  path(ctx, fill);
  // soft highlight
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.ellipse(256 - r * 0.42, cy - r * 0.5, r * 0.22, r * 0.12, -0.6, 0, TAU);
  ctx.fill();
}
function cheeks(ctx: CanvasRenderingContext2D, cy: number, color = 'rgba(255,110,110,0.45)') {
  ctx.fillStyle = color;
  for (const x of [156, 356]) {
    ctx.beginPath();
    ctx.ellipse(x, cy, 26, 15, 0, 0, TAU);
    ctx.fill();
  }
}

const art: Record<TemplateId, (ctx: CanvasRenderingContext2D) => void> = {
  shock(ctx) {
    face(ctx, '#ffe27a');
    // raised brows, wide eyes with tiny pupils
    line(ctx, [150, 176, 206, 160], 12);
    line(ctx, [306, 160, 362, 176], 12);
    for (const x of [190, 322]) {
      circle(ctx, x, 236, 44);
      path(ctx, '#ffffff');
      circle(ctx, x, 240, 12);
      path(ctx, INK, INK, 0);
    }
    // gasping O mouth
    ctx.beginPath();
    ctx.ellipse(256, 360, 42, 56, 0, 0, TAU);
    path(ctx, '#6b1f1f');
    // sweat drop
    ctx.beginPath();
    ctx.moveTo(404, 150);
    ctx.quadraticCurveTo(436, 200, 404, 216);
    ctx.quadraticCurveTo(372, 200, 404, 150);
    path(ctx, '#7fd3ff', INK, 8);
  },
  cat(ctx) {
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath();
    ctx.ellipse(256, 470, 130, 16, 0, 0, TAU);
    ctx.fill();
    // ears
    for (const sgn of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(256 + sgn * 150, 210);
      ctx.lineTo(256 + sgn * 168, 70);
      ctx.lineTo(256 + sgn * 60, 150);
      ctx.closePath();
      path(ctx, '#ff9f43');
      ctx.beginPath();
      ctx.moveTo(256 + sgn * 136, 180);
      ctx.lineTo(256 + sgn * 150, 104);
      ctx.lineTo(256 + sgn * 88, 150);
      ctx.closePath();
      path(ctx, '#ffc2d1', INK, 0);
    }
    ctx.beginPath();
    ctx.ellipse(256, 290, 190, 160, 0, 0, TAU);
    path(ctx, '#ff9f43');
    // stripes
    line(ctx, [256, 132, 256, 176], 12, '#d9741c');
    line(ctx, [216, 138, 224, 172], 10, '#d9741c');
    line(ctx, [296, 138, 288, 172], 10, '#d9741c');
    // happy closed eyes
    line(ctx, [164, 262, 192, 238, 220, 262], 13);
    line(ctx, [292, 262, 320, 238, 348, 262], 13);
    // nose and open meowing mouth
    ctx.beginPath();
    ctx.moveTo(240, 300);
    ctx.lineTo(272, 300);
    ctx.lineTo(256, 318);
    ctx.closePath();
    path(ctx, '#ff7b9c', INK, 7);
    ctx.beginPath();
    ctx.moveTo(214, 334);
    ctx.quadraticCurveTo(256, 330, 298, 334);
    ctx.quadraticCurveTo(290, 404, 256, 406);
    ctx.quadraticCurveTo(222, 404, 214, 334);
    path(ctx, '#6b1f1f');
    // whiskers
    for (const sgn of [-1, 1]) {
      line(ctx, [256 + sgn * 110, 320, 256 + sgn * 214, 300], 7);
      line(ctx, [256 + sgn * 110, 344, 256 + sgn * 218, 352], 7);
    }
    cheeks(ctx, 318, 'rgba(255,90,120,0.35)');
  },
  chick(ctx) {
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath();
    ctx.ellipse(256, 468, 150, 16, 0, 0, TAU);
    ctx.fill();
    // body
    circle(ctx, 256, 262, 168);
    path(ctx, '#ffd84d');
    // tuft
    line(ctx, [246, 96, 236, 58], 12);
    line(ctx, [262, 96, 280, 62], 12);
    // wings, up in surprise
    for (const sgn of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(256 + sgn * 160, 270);
      ctx.quadraticCurveTo(256 + sgn * 232, 196, 256 + sgn * 214, 150);
      ctx.quadraticCurveTo(256 + sgn * 170, 214, 256 + sgn * 146, 220);
      ctx.closePath();
      path(ctx, '#ffc21a');
    }
    // eyes with shine
    for (const x of [200, 312]) {
      circle(ctx, x, 230, 26);
      path(ctx, INK, INK, 0);
      circle(ctx, x - 8, 220, 9);
      path(ctx, '#ffffff', INK, 0);
    }
    // open beak
    ctx.beginPath();
    ctx.moveTo(220, 282);
    ctx.lineTo(292, 282);
    ctx.lineTo(256, 316);
    ctx.closePath();
    path(ctx, '#ff8a1f', INK, 9);
    ctx.beginPath();
    ctx.moveTo(228, 296);
    ctx.lineTo(284, 296);
    ctx.lineTo(256, 340);
    ctx.closePath();
    path(ctx, '#ff6a00', INK, 9);
    cheeks(ctx, 280, 'rgba(255,110,90,0.4)');
    // eggshell
    ctx.beginPath();
    ctx.moveTo(88, 338);
    const zig = [120, 372, 160, 334, 200, 374, 240, 336, 280, 376, 320, 336, 360, 374, 400, 334, 424, 360];
    for (let i = 0; i < zig.length; i += 2) ctx.lineTo(zig[i], zig[i + 1]);
    ctx.quadraticCurveTo(430, 460, 256, 460);
    ctx.quadraticCurveTo(82, 460, 88, 338);
    ctx.closePath();
    path(ctx, '#fbf6ec');
  },
  trophy(ctx) {
    // confetti
    const conf = ['#3ee0a6', '#ff5f84', '#5ec8ff', '#7c5cff', '#ffd23f'];
    for (let i = 0; i < 18; i++) {
      const x = 40 + ((i * 97) % 432);
      const y = 30 + ((i * 53) % 150) + (i % 2) * 230;
      if (x > 120 && x < 392 && y > 60) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(i);
      ctx.fillStyle = conf[i % 5];
      ctx.fillRect(-9, -4, 18, 8);
      ctx.restore();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath();
    ctx.ellipse(256, 470, 140, 16, 0, 0, TAU);
    ctx.fill();
    // handles
    for (const sgn of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(256 + sgn * 128, 180, 58, 66, 0, 0, TAU);
      path(ctx, null, INK, 30);
      ctx.beginPath();
      ctx.ellipse(256 + sgn * 128, 180, 58, 66, 0, 0, TAU);
      path(ctx, null, '#ffc21a', 14);
    }
    // cup
    ctx.beginPath();
    ctx.moveTo(140, 96);
    ctx.lineTo(372, 96);
    ctx.quadraticCurveTo(372, 300, 256, 316);
    ctx.quadraticCurveTo(140, 300, 140, 96);
    ctx.closePath();
    path(ctx, '#ffc21a');
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.ellipse(186, 160, 16, 48, -0.2, 0, TAU);
    ctx.fill();
    // star
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + (k * Math.PI) / 5;
      const r = k % 2 ? 22 : 50;
      ctx.lineTo(256 + Math.cos(a) * r, 196 + Math.sin(a) * r);
    }
    ctx.closePath();
    path(ctx, '#fff3b0', INK, 8);
    // stem and base
    ctx.beginPath();
    ctx.roundRect(232, 312, 48, 70, 10);
    path(ctx, '#e0a300');
    ctx.beginPath();
    ctx.roundRect(160, 376, 192, 70, 18);
    path(ctx, '#3a3f3c');
    ctx.beginPath();
    ctx.roundRect(206, 394, 100, 34, 8);
    path(ctx, '#ffc21a', INK, 7);
  },
  funny(ctx) {
    face(ctx, '#ffd23f');
    // winking eyes: one ^ and one dot
    line(ctx, [170, 236, 196, 210, 222, 236], 13);
    circle(ctx, 316, 226, 20);
    path(ctx, INK, INK, 0);
    // big open grin with tongue
    ctx.beginPath();
    ctx.moveTo(156, 292);
    ctx.quadraticCurveTo(256, 300, 356, 292);
    ctx.quadraticCurveTo(346, 410, 256, 412);
    ctx.quadraticCurveTo(166, 410, 156, 292);
    ctx.closePath();
    path(ctx, '#6b1f1f');
    ctx.save();
    ctx.clip();
    circle(ctx, 286, 410, 56);
    path(ctx, '#ff7b8a', INK, 0);
    ctx.restore();
    ctx.beginPath();
    ctx.moveTo(156, 292);
    ctx.quadraticCurveTo(256, 300, 356, 292);
    ctx.quadraticCurveTo(346, 410, 256, 412);
    ctx.quadraticCurveTo(166, 410, 156, 292);
    path(ctx, null);
    cheeks(ctx, 300);
  },
  laughing(ctx) {
    face(ctx, '#ffcc33');
    // squeezed eyes
    line(ctx, [158, 214, 206, 236, 158, 256], 13);
    line(ctx, [354, 214, 306, 236, 354, 256], 13);
    // wide laughing mouth
    ctx.beginPath();
    ctx.moveTo(150, 286);
    ctx.lineTo(362, 286);
    ctx.quadraticCurveTo(352, 420, 256, 420);
    ctx.quadraticCurveTo(160, 420, 150, 286);
    ctx.closePath();
    path(ctx, '#6b1f1f');
    ctx.beginPath();
    ctx.rect(170, 288, 172, 30);
    path(ctx, '#ffffff', INK, 0);
    ctx.beginPath();
    ctx.moveTo(150, 286);
    ctx.lineTo(362, 286);
    ctx.quadraticCurveTo(352, 420, 256, 420);
    ctx.quadraticCurveTo(160, 420, 150, 286);
    ctx.closePath();
    path(ctx, null);
    // tears
    for (const [x, dir] of [
      [128, -1],
      [384, 1],
    ] as const) {
      ctx.beginPath();
      ctx.moveTo(x, 238);
      ctx.quadraticCurveTo(x + dir * 46, 280, x + dir * 30, 318);
      ctx.quadraticCurveTo(x + dir * 6, 340, x - dir * 8, 306);
      ctx.quadraticCurveTo(x - dir * 14, 270, x, 238);
      path(ctx, '#5ec8ff', INK, 9);
    }
  },
  angry(ctx) {
    // steam puffs
    for (const [x, y, r] of [
      [118, 118, 30],
      [92, 82, 20],
      [394, 118, 30],
      [420, 82, 20],
    ] as const) {
      circle(ctx, x, y, r);
      path(ctx, '#f2f2f2', INK, 8);
    }
    face(ctx, '#ff5a3c');
    // brows
    line(ctx, [150, 188, 228, 222], 16);
    line(ctx, [362, 188, 284, 222], 16);
    // eyes
    circle(ctx, 196, 250, 18);
    path(ctx, INK, INK, 0);
    circle(ctx, 316, 250, 18);
    path(ctx, INK, INK, 0);
    // clenched teeth
    ctx.beginPath();
    ctx.roundRect(176, 320, 160, 58, 18);
    path(ctx, '#ffffff');
    line(ctx, [176, 349, 336, 349], 8);
    for (const x of [216, 256, 296]) line(ctx, [x, 322, x, 376], 7);
  },
  meme(ctx) {
    face(ctx, '#f4c99a');
    // one raised brow, one flat
    line(ctx, [156, 190, 190, 168, 230, 176], 13);
    line(ctx, [288, 204, 360, 204], 13);
    // half-lidded side-eye
    for (const x of [196, 322]) {
      ctx.beginPath();
      ctx.ellipse(x, 246, 40, 26, 0, 0, TAU);
      path(ctx, '#ffffff', INK, 9);
      circle(ctx, x + 20, 252, 14);
      path(ctx, INK, INK, 0);
      ctx.beginPath();
      ctx.moveTo(x - 42, 240);
      ctx.lineTo(x + 42, 240);
      path(ctx, null, INK, 11);
    }
    // smirk
    ctx.beginPath();
    ctx.moveTo(206, 352);
    ctx.quadraticCurveTo(270, 362, 322, 334);
    path(ctx, null, INK, 12);
  },
  gaming(ctx) {
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath();
    ctx.ellipse(256, 418, 170, 18, 0, 0, TAU);
    ctx.fill();
    // controller body with grips
    ctx.beginPath();
    ctx.moveTo(130, 200);
    ctx.bezierCurveTo(190, 178, 322, 178, 382, 200);
    ctx.bezierCurveTo(452, 222, 476, 384, 430, 398);
    ctx.bezierCurveTo(392, 410, 360, 340, 330, 330);
    ctx.lineTo(182, 330);
    ctx.bezierCurveTo(152, 340, 120, 410, 82, 398);
    ctx.bezierCurveTo(36, 384, 60, 222, 130, 200);
    ctx.closePath();
    path(ctx, '#7c5cff');
    // d-pad
    ctx.beginPath();
    ctx.roundRect(126, 240, 72, 24, 6);
    ctx.roundRect(150, 216, 24, 72, 6);
    path(ctx, INK, INK, 0);
    // buttons
    const btn = [
      [356, 224, '#3ee0a6'],
      [390, 254, '#ff5a3c'],
      [322, 254, '#5ec8ff'],
      [356, 284, '#ffd23f'],
    ] as const;
    for (const [x, y, c] of btn) {
      circle(ctx, x, y, 16);
      path(ctx, c, INK, 7);
    }
    // sticks
    for (const x of [214, 298]) {
      circle(ctx, x, 300, 22);
      path(ctx, '#2c2f33', INK, 7);
    }
  },
  birthday(ctx) {
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath();
    ctx.ellipse(256, 446, 190, 18, 0, 0, TAU);
    ctx.fill();
    // plate
    ctx.beginPath();
    ctx.ellipse(256, 424, 186, 26, 0, 0, TAU);
    path(ctx, '#e9eef0');
    // tiers
    ctx.beginPath();
    ctx.roundRect(110, 320, 292, 104, 20);
    path(ctx, '#8a4b2a');
    ctx.beginPath();
    ctx.roundRect(150, 238, 212, 92, 18);
    path(ctx, '#ff8fb1');
    // icing drips
    ctx.beginPath();
    ctx.moveTo(110, 344);
    for (let x = 110; x <= 402; x += 36.5) ctx.quadraticCurveTo(x + 18, 384, x + 36.5, 344);
    ctx.lineTo(402, 330);
    ctx.lineTo(110, 330);
    ctx.closePath();
    path(ctx, '#fff3f7', INK, 8);
    // sprinkles
    const sp = ['#3ee0a6', '#ffd23f', '#5ec8ff', '#7c5cff'];
    for (let i = 0; i < 10; i++) {
      const x = 170 + ((i * 67) % 176);
      const y = 264 + ((i * 29) % 48);
      line(ctx, [x, y, x + 10, y + 6], 6, sp[i % 4]);
    }
    // candles
    for (const x of [200, 256, 312]) {
      ctx.beginPath();
      ctx.roundRect(x - 9, 168, 18, 72, 5);
      path(ctx, '#5ec8ff', INK, 7);
      ctx.beginPath();
      ctx.moveTo(x, 118);
      ctx.quadraticCurveTo(x + 18, 146, x, 160);
      ctx.quadraticCurveTo(x - 18, 146, x, 118);
      path(ctx, '#ffb020', INK, 6);
    }
  },
  captions(ctx) {
    // a big speech bubble to write in
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath();
    ctx.ellipse(256, 440, 140, 14, 0, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(56, 96, 400, 270, 70);
    ctx.moveTo(170, 360);
    path(ctx, '#ffffff');
    ctx.beginPath();
    ctx.moveTo(150, 352);
    ctx.lineTo(120, 430);
    ctx.lineTo(226, 362);
    path(ctx, '#ffffff');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(140, 340, 92, 20);
  },
  reaction(ctx) {
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath();
    ctx.ellipse(256, 452, 150, 14, 0, 0, TAU);
    ctx.fill();
    // rounded chat bubble with a tail
    ctx.beginPath();
    ctx.roundRect(86, 120, 340, 250, 60);
    path(ctx, '#3ee0a6');
    ctx.beginPath();
    ctx.moveTo(330, 360);
    ctx.lineTo(392, 432);
    ctx.lineTo(380, 352);
    path(ctx, '#3ee0a6');
    ctx.fillStyle = '#3ee0a6';
    ctx.fillRect(320, 340, 70, 22);
    // heart
    ctx.beginPath();
    ctx.moveTo(256, 330);
    ctx.bezierCurveTo(160, 268, 170, 176, 226, 176);
    ctx.bezierCurveTo(246, 176, 256, 192, 256, 204);
    ctx.bezierCurveTo(256, 192, 266, 176, 286, 176);
    ctx.bezierCurveTo(342, 176, 352, 268, 256, 330);
    ctx.closePath();
    path(ctx, '#ff4d6d', INK, 11);
    // +1 badge
    circle(ctx, 412, 132, 42);
    path(ctx, '#ffd23f', INK, 9);
    line(ctx, [392, 132, 414, 132], 9);
    line(ctx, [403, 121, 403, 143], 9);
    line(ctx, [426, 116, 426, 150], 9);
  },
};

const T = (p: Omit<Caption, 'id'>): Omit<Caption, 'id'> => p;
const meme = { color: '#ffffff', strokeColor: '#000000', stroke: 0.26, font: 'lalezar' };

export const TEMPLATES: Template[] = [
  {
    id: 'funny',
    category: 'funny',
    nameAr: 'مضحك',
    nameEn: 'Funny',
    draw: art.funny,
    captions: (l) => [T({ text: l === 'ar' ? 'ههههه' : 'HAHAHA', x: 0.5, y: 0.1, size: 0.13, color: '#ffd23f', strokeColor: INK, stroke: 0.24, font: l === 'ar' ? 'lalezar' : 'bangers', animIn: 'bounce' })],
    sounds: [{ effect: 'boing', offset: 0.15 }],
  },
  {
    id: 'laughing',
    category: 'funny',
    nameAr: 'ضحك',
    nameEn: 'Laughing',
    draw: art.laughing,
    captions: (l) => [T({ text: l === 'ar' ? 'ميت من الضحك' : 'DYING', x: 0.5, y: 0.09, size: 0.11, color: '#ffffff', strokeColor: INK, stroke: 0.24, font: l === 'ar' ? 'changa' : 'bangers', animLoop: 'shake' })],
    sounds: [
      { effect: 'boing', offset: 0, voice: ['high'] },
      { effect: 'boing', offset: 0.55, voice: ['high'], volume: 0.8 },
      { effect: 'pop', offset: 1.1 },
    ],
  },
  {
    id: 'angry',
    category: 'reactions',
    nameAr: 'غاضب',
    nameEn: 'Angry',
    draw: art.angry,
    captions: (l) => [T({ text: l === 'ar' ? 'خلاص زعلت!' : "I'M MAD!", x: 0.5, y: 0.89, size: 0.12, color: '#ffffff', strokeColor: '#b3001b', stroke: 0.26, font: l === 'ar' ? 'reem-kufi' : 'anton', animLoop: 'shake', animIn: 'zoom' })],
    sounds: [
      { effect: 'drum', offset: 0, voice: ['deep', 'distortion'] },
      { effect: 'drum', offset: 0.45, voice: ['deep', 'distortion'], volume: 0.9 },
    ],
  },
  {
    id: 'meme',
    category: 'memes',
    nameAr: 'ميمز عربي',
    nameEn: 'Arabic meme',
    draw: art.meme,
    captions: (l) => [
      T({ ...meme, text: l === 'ar' ? 'لما أحد يقولي' : 'WHEN SOMEONE SAYS', x: 0.5, y: 0.08, size: 0.095 }),
      T({ ...meme, text: l === 'ar' ? '«دقيقة وأجيك»' : '"BE THERE IN A MINUTE"', x: 0.5, y: 0.92, size: 0.095, start: 0.6, animIn: 'pop' }),
    ],
    sounds: [{ effect: 'whistle', offset: 0.6, voice: ['echo'] }],
  },
  {
    id: 'gaming',
    category: 'gaming',
    nameAr: 'ألعاب',
    nameEn: 'Gaming',
    draw: art.gaming,
    captions: (l) => [
      T({ text: 'GG', x: 0.5, y: 0.17, size: 0.2, color: '#3ee0a6', color2: '#5ec8ff', gradAngle: 90, strokeColor: INK, stroke: 0.18, font: 'bangers', glow: { color: '#3ee0a6', size: 0.25 }, animIn: 'zoom' }),
      T({ text: l === 'ar' ? 'فزنا!' : 'WE WON!', x: 0.5, y: 0.88, size: 0.11, color: '#ffd23f', strokeColor: INK, stroke: 0.24, font: l === 'ar' ? 'lalezar' : 'bangers', start: 0.8, animIn: 'slide' }),
    ],
    sounds: [
      { effect: 'beep', offset: 0, pitch: 7 },
      { effect: 'beep', offset: 0.2, pitch: 12 },
      { effect: 'tada', offset: 0.8 },
    ],
  },
  {
    id: 'birthday',
    category: 'celebration',
    nameAr: 'عيد ميلاد',
    nameEn: 'Birthday',
    draw: art.birthday,
    captions: (l) => [
      T({
        text: l === 'ar' ? 'كل عام وأنت بخير' : 'HAPPY BIRTHDAY',
        x: 0.5,
        y: 0.1,
        size: 0.1,
        color: '#ff4d8d',
        color2: '#ffb020',
        gradAngle: 0,
        strokeColor: '#ffffff',
        stroke: 0.24,
        font: l === 'ar' ? 'amiri' : 'permanent-marker',
        animLoop: 'pulse',
        animIn: 'fade',
      }),
    ],
    sounds: [
      { effect: 'tada', offset: 0 },
      { effect: 'bell', offset: 0.9, voice: ['reverb'] },
    ],
  },
  {
    id: 'captions',
    category: 'reactions',
    nameAr: 'نص متحرك',
    nameEn: 'Animated captions',
    draw: art.captions,
    captions: (l) => {
      const words = l === 'ar' ? ['يلا', 'نبدأ', 'الحين!'] : ['READY', 'SET', 'GO!'];
      const anim = ['pop', 'slide', 'zoom'] as const;
      const col = [INK, '#7c5cff', '#ff4d6d'];
      return words.map((w, i) =>
        T({ text: w, x: 0.5, y: 0.45, size: 0.16, color: col[i], strokeColor: '#ffffff', stroke: 0.12, font: l === 'ar' ? 'lalezar' : 'anton', start: i, end: i === 2 ? undefined : i + 1, animIn: anim[i], animOut: i < 2 }),
      );
    },
    sounds: [
      { effect: 'pop', offset: 0 },
      { effect: 'pop', offset: 1, pitch: 4 },
      { effect: 'pop', offset: 2, pitch: 7 },
    ],
  },
  {
    id: 'reaction',
    category: 'reactions',
    nameAr: 'ردود الدردشة',
    nameEn: 'Chat reaction',
    draw: art.reaction,
    captions: (l) => [
      T({ text: l === 'ar' ? 'تمام!' : 'OK!', x: 0.5, y: 0.89, size: 0.12, color: '#ffffff', strokeColor: INK, stroke: 0.2, font: l === 'ar' ? 'cairo' : 'anton', bg: { color: INK, opacity: 0.85, pad: 0.35, radius: 0.5 }, animIn: 'pop' }),
    ],
    sounds: [
      { effect: 'pop', offset: 0 },
      { effect: 'bell', offset: 0.25, volume: 0.7 },
    ],
  },
  {
    id: 'shock',
    category: 'memes',
    nameAr: 'والله؟!',
    nameEn: 'Seriously?!',
    draw: art.shock,
    captions: (l) => [
      T({ ...meme, text: l === 'ar' ? 'لما تشوف الفاتورة' : 'WHEN YOU SEE THE BILL', x: 0.5, y: 0.08, size: 0.09 }),
      T({ ...meme, text: l === 'ar' ? 'والله؟!' : 'SERIOUSLY?!', x: 0.5, y: 0.9, size: 0.12, start: 0.5, animIn: 'zoom', animLoop: 'shake' }),
    ],
    sounds: [
      { effect: 'whistle', offset: 0, pitch: -5 },
      { effect: 'drum', offset: 0.5, volume: 0.9 },
    ],
  },
  {
    id: 'cat',
    category: 'animals',
    nameAr: 'قطّوس',
    nameEn: 'Kitty',
    draw: art.cat,
    captions: (l) => [T({ text: l === 'ar' ? 'مياااو' : 'MEOOW', x: 0.5, y: 0.9, size: 0.12, color: '#ffffff', strokeColor: INK, stroke: 0.24, font: l === 'ar' ? 'lalezar' : 'bangers', animIn: 'bounce' })],
    sounds: [{ effect: 'meow', offset: 0.1 }],
    matte: '#2a2340',
  },
  {
    id: 'chick',
    category: 'animals',
    nameAr: 'صوصو',
    nameEn: 'Chick',
    draw: art.chick,
    captions: (l) => [T({ text: l === 'ar' ? 'صباح الخير!' : 'GOOD MORNING!', x: 0.5, y: 0.08, size: 0.1, color: '#ffd23f', strokeColor: INK, stroke: 0.24, font: l === 'ar' ? 'changa' : 'bangers', animIn: 'pop', animLoop: 'pulse' })],
    sounds: [
      { effect: 'chirp', offset: 0 },
      { effect: 'chirp', offset: 0.7, pitch: 3, volume: 0.8 },
    ],
    matte: '#13324a',
  },
  {
    id: 'trophy',
    category: 'celebration',
    nameAr: 'مبروك',
    nameEn: 'Congrats',
    draw: art.trophy,
    captions: (l) => [
      T({ text: l === 'ar' ? 'ألف مبروك!' : 'CONGRATS!', x: 0.5, y: 0.93, size: 0.11, color: '#ffd23f', color2: '#ff8a1f', gradAngle: 90, strokeColor: INK, stroke: 0.22, font: l === 'ar' ? 'reem-kufi' : 'anton', animIn: 'zoom' }),
    ],
    sounds: [
      { effect: 'tada', offset: 0 },
      { effect: 'cheer', offset: 0.4, volume: 0.8 },
    ],
    matte: '#123a2b',
  },
];

/** The template's art as a transparent PNG canvas (512×512). */
export function templateCanvas(tpl: Template): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  tpl.draw(c.getContext('2d')!);
  return c;
}
export const templatePng = (tpl: Template) => new Promise<Blob>((resolve, reject) => templateCanvas(tpl).toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png'));

/** Captions, sound clips and sound layers of a template, with fresh ids. */
export function templateParts(tpl: Template, lang: 'ar' | 'en') {
  const captions: Caption[] = tpl.captions(lang).map((c) => ({ ...c, id: newId(), rotation: 0 }));
  const clips: AudioClip[] = [];
  const tracks: AudioTrack[] = [];
  for (const snd of tpl.sounds) {
    const pcm = effectPcm(snd.effect, SAMPLE_RATE);
    if (!pcm) continue;
    const clip: AudioClip = { id: newId(), origin: 'effect', name: snd.effect, pcm, effectId: snd.effect };
    clips.push(clip);
    tracks.push({ id: newId(), clipId: clip.id, start: 0, offset: snd.offset, volume: snd.volume ?? 1, fadeIn: 0, fadeOut: 0, loop: false, linked: false, pitch: snd.pitch, voice: snd.voice });
  }
  return { captions, clips, tracks };
}

/** A fresh edit for a new project made from a template. */
export function templateEdit(tpl: Template, lang: 'ar' | 'en', base: EditState): { edit: EditState; clips: AudioClip[] } {
  const { captions, clips, tracks } = templateParts(tpl, lang);
  const [main, ...layers] = tracks;
  const edit: EditState = {
    ...base,
    captions,
    outline: { enabled: true, width: 8, color: '#ffffff' },
    matte: tpl.matte ?? '#1f2421',
    trim: { start: 0, end: 3 },
    audio: main ? { ...base.audio, ...main, linked: false } : base.audio,
    tracks: layers,
  };
  delete (edit.audio as Partial<AudioTrack>).id;
  return { edit, clips };
}
