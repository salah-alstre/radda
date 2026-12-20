import type { LoadedSource } from './media';

// A locally generated example: a bouncing sticker with a bright flash at exactly 1.0 s,
// paired with a beep effect at 1.0 s. It doubles as the sync acceptance fixture.

export const EXAMPLE_DURATION = 3;
export const EXAMPLE_CUE = 1.0;
const SIZE = 512;

function drawExample(ctx: CanvasRenderingContext2D, t: number) {
  ctx.clearRect(0, 0, SIZE, SIZE);
  const bounce = Math.abs(Math.sin(t * Math.PI * 1.5));
  const squash = 1 + 0.12 * (1 - bounce);
  const cy = 330 - bounce * 90;
  const flash = t >= EXAMPLE_CUE && t < EXAMPLE_CUE + 0.1;

  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath();
  ctx.ellipse(256, 440, 110 - bounce * 30, 18, 0, 0, Math.PI * 2);
  ctx.fill();

  // body
  ctx.save();
  ctx.translate(256, cy);
  ctx.scale(squash, 1 / squash);
  ctx.fillStyle = '#3ee0a6';
  ctx.strokeStyle = '#1f2421';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(-120, -110);
  ctx.lineTo(70, -110);
  ctx.lineTo(120, -60);
  ctx.lineTo(120, 110);
  ctx.lineTo(-120, 110);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#bff5df';
  ctx.beginPath();
  ctx.moveTo(70, -110);
  ctx.lineTo(70, -60);
  ctx.lineTo(120, -60);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // face
  ctx.fillStyle = '#1f2421';
  const blink = (t % 1.4) > 1.3 ? 0.15 : 1;
  ctx.beginPath();
  ctx.ellipse(-45, -15, 14, 18 * blink, 0, 0, Math.PI * 2);
  ctx.ellipse(45, -15, 14, 18 * blink, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  const open = flash || (t > EXAMPLE_CUE && t < EXAMPLE_CUE + 0.6) ? 26 : 8;
  ctx.ellipse(0, 45, 32, open, 0, 0, Math.PI);
  ctx.fill();
  ctx.restore();

  // sound waves after the cue
  if (t > EXAMPLE_CUE) {
    const k = Math.min(1, (t - EXAMPLE_CUE) / 0.8);
    ctx.strokeStyle = `rgba(31,36,33,${1 - k})`;
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    for (let i = 1; i <= 3; i++) {
      ctx.beginPath();
      ctx.arc(256, cy - 20, 140 + i * 26 + k * 40, -Math.PI * 0.2, Math.PI * 0.2);
      ctx.stroke();
    }
  }

  // the visual cue: a white starburst covering most of the frame for 100 ms
  if (flash) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      const r = i % 2 ? 250 : 200;
      ctx.lineTo(256 + Math.cos(a) * r, 256 + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
  }
}

export function makeExampleSource(name: string): LoadedSource {
  const c = document.createElement('canvas');
  c.width = SIZE;
  c.height = SIZE;
  const ctx = c.getContext('2d')!;
  const frame = (t: number) => {
    const tt = ((t % EXAMPLE_DURATION) + EXAMPLE_DURATION) % EXAMPLE_DURATION;
    drawExample(ctx, tt);
    return c;
  };
  return {
    kind: 'frames',
    name,
    file: new Blob([], { type: 'application/x-radda-example' }),
    width: SIZE,
    height: SIZE,
    duration: EXAMPLE_DURATION,
    hasAlpha: true,
    isExample: true,
    frameSync: frame,
    seekFrame: async (t) => frame(t),
    dispose: () => {
      c.width = 1;
    },
  };
}
