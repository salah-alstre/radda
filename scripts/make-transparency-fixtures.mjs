// Transparency fixture: a portrait clip (it leaves see-through margins in a square sticker with no
// background) whose picture contains pure white, including along its own left and right edges.
// If anything ever turned white into transparency, these areas would lose their opacity in the
// tests. A white square moves (so the sticker is animated) and the sound is a steady 440 Hz tone.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import ffmpeg from 'ffmpeg-static';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'transparency');
mkdirSync(out, { recursive: true });

execFileSync(
  ffmpeg,
  [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=0x1d4e89:s=288x512:r=30:d=3',
    '-f', 'lavfi', '-i', "aevalsrc='0.35*sin(2*PI*440*t)':s=48000:d=3",
    '-f', 'lavfi', '-i', 'color=c=white:s=48x48:r=30:d=3',
    '-filter_complex', [
      '[0:v]drawbox=x=0:y=0:w=24:h=512:color=white:t=fill', // white strip on the clip's left edge
      'drawbox=x=264:y=0:w=24:h=512:color=white:t=fill', // and on its right edge
      'drawbox=x=94:y=40:w=100:h=60:color=white:t=fill[bg]', // a white block inside
      "[bg][2:v]overlay=x='40+mod(t*120\\,160)':y=300:eval=frame[v]", // moving white square (per-frame position)
    ].join(','),
    '-map', '[v]', '-map', '1:a',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '30',
    '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart',
    join(out, 'portrait-white.mp4'),
  ],
  { stdio: 'inherit' },
);
console.log('transparency fixture ready in', out);
