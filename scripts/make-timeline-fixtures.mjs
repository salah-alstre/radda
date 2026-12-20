// Timeline/preview fixtures: portrait clips whose every frame carries its own index as a 10-bit
// barcode (white squares along the top) and whose sound is a stepped tone (one pitch per second),
// so a test can tell which frame is on screen and which moment is being heard.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import ffmpeg from 'ffmpeg-static';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'timeline');
mkdirSync(out, { recursive: true });

/** Frame-index barcode: bit k is a 28×28 white square at x = 8 + 34k, y = 8. Read it with `readBarcode` in tests. */
const barcode = Array.from({ length: 10 }, (_, k) => `drawbox=x=${8 + 34 * k}:y=8:w=28:h=28:color=white:t=fill:enable='eq(mod(floor(n/${2 ** k})\\,2)\\,1)'`).join(',');
// A sweeping bar shows motion to a person watching (no font needed).
const bar = "drawbox=x='mod(t*120\\,348)':y=300:w=12:h=200:color=0x3ee0a6:t=fill";

const make = (name, seconds, gop) =>
  execFileSync(
    ffmpeg,
    [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', `color=c=0x203040:s=360x640:r=30:d=${seconds}`,
      // 300 Hz + 100 Hz per whole second (wrapping every 10 s): which second plays is audible and measurable.
      '-f', 'lavfi', '-i', `aevalsrc='0.4*sin(2*PI*(300+100*mod(floor(t)\\,10))*t)':s=48000:d=${seconds}`,
      '-vf', `${barcode},${bar}`,
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', String(gop), '-keyint_min', String(gop), '-sc_threshold', '0',
      '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart',
      join(out, name),
    ],
    { stdio: 'inherit' },
  );

make('portrait-12s.mp4', 12, 30); // keyframe every second, like a phone camera clip
make('portrait-longgop-40s.mp4', 40, 300); // keyframes 10 s apart: worst case for seeking
console.log('timeline fixtures ready in', out);
