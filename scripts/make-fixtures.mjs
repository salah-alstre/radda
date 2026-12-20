// Deterministic local test fixtures, generated with a native FFmpeg (ffmpeg-static, dev only).
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import ffmpeg from 'ffmpeg-static';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'fixtures');
mkdirSync(out, { recursive: true });
const run = (args) => execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
const f = (n) => join(out, n);

// 4 s, black, full white flash during [1.0, 1.1) and a 1 kHz beep during [1.0, 1.15).
run([
  '-f', 'lavfi', '-i', 'color=c=black:s=640x360:r=30:d=4',
  '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=48000:duration=4',
  '-vf', "drawbox=x=0:y=0:w=iw:h=ih:color=white:t=fill:enable='between(t,1,1.099)'",
  '-af', "volume='if(between(t,1,1.15),6,0)':eval=frame", // sine source amplitude is 1/8
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', f('flash-beep.mp4'),
]);
// Video with a continuous 440 Hz tone (to be replaced).
run([
  '-f', 'lavfi', '-i', 'testsrc=s=480x480:r=30:d=3',
  '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=3',
  '-af', 'volume=5',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', f('tone440.mp4'),
]);
// Replacement: 1500 Hz tone.
run(['-f', 'lavfi', '-i', 'sine=frequency=1500:sample_rate=48000:duration=3', '-af', 'volume=5', f('tone1500.wav')]);
// Simulated microphone input: 700 Hz "voice" with a gap, used as the fake capture device.
run(['-f', 'lavfi', '-i', "sine=frequency=700:sample_rate=48000:duration=6", '-af', "volume='if(lt(mod(t,1),0.6),5.6,0)':eval=frame", '-ac', '1', f('voice.wav')]);
// Transparent PNG with a mint square.
run([
  '-f', 'lavfi', '-i', 'color=c=black@0.0:s=600x600,format=rgba',
  '-f', 'lavfi', '-i', 'color=c=0x3ee0a6:s=300x300,format=rgba',
  '-filter_complex', '[0][1]overlay=150:150:format=auto,format=rgba',
  '-frames:v', '1', f('sticker.png'),
]);
// Opaque photo: a red-orange disc (the subject) on a noisy blue-grey backdrop, for background removal.
run([
  '-f', 'lavfi', '-i', 'color=c=0x9fb7cc:s=640x480,format=rgb24,noise=alls=14:allf=t',
  '-vf', "geq=r='if(lt(hypot(X-300,Y-250),130),225,r(X,Y))':g='if(lt(hypot(X-300,Y-250),130),75,g(X,Y))':b='if(lt(hypot(X-300,Y-250),130),40,b(X,Y))'",
  '-frames:v', '1', '-q:v', '3', f('photo-object.jpg'),
]);
// Animated GIF, 2 s at 10 fps.
run(['-f', 'lavfi', '-i', 'testsrc=s=200x200:r=10:d=2', '-vf', 'split[a][b];[a]palettegen[p];[b][p]paletteuse', '-loop', '0', f('anim.gif')]);
// HEVC clip (often not decodable by Chromium builds) for the codec-failure path.
try {
  run(['-f', 'lavfi', '-i', 'testsrc=s=320x320:r=30:d=2', '-f', 'lavfi', '-i', 'sine=frequency=880:duration=2', '-c:v', 'libx265', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', f('hevc.mp4')]);
} catch {
  console.warn('libx265 not available, skipping hevc.mp4');
}
// Corrupt and mislabelled inputs.
const junk = Buffer.alloc(4096);
let s = 12345;
for (let i = 0; i < junk.length; i++) junk[i] = (s = (s * 1103515245 + 12345) >>> 0) >>> 24;
writeFileSync(f('corrupt.mp4'), junk);
writeFileSync(f('not-an-image.png'), 'this is text, not a PNG');
console.log('fixtures ready:', ['flash-beep.mp4', 'tone440.mp4', 'tone1500.wav', 'voice.wav', 'sticker.png', 'photo-object.jpg', 'anim.gif', 'hevc.mp4', 'corrupt.mp4', 'not-an-image.png'].filter((n) => existsSync(f(n))).join(', '));
