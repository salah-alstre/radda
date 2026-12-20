// Reproducible fixtures for audio-extraction regressions (real codecs/containers phones produce).
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import ffmpeg from 'ffmpeg-static';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'audio');
mkdirSync(out, { recursive: true });
const f = (n) => join(out, n);
const ok = [];
const run = (name, args) => {
  try {
    execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args, f(name)], { stdio: 'inherit' });
    ok.push(name);
  } catch {
    console.warn('skip', name);
  }
};
// 3 s clip: gray video, 880 Hz tone that starts at exactly 1.0 s.
const V = ['-f', 'lavfi', '-i', 'color=c=gray:s=320x240:r=30:d=3'];
const A = (hz = 880) => ['-f', 'lavfi', '-i', `sine=frequency=${hz}:sample_rate=48000:duration=3`];
const GATE = ['-af', "volume='if(gte(t,1),6,0)':eval=frame"];
const H264 = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'];

run('mov-pcm-s16le.mov', [...V, ...A(), ...GATE, ...H264, '-c:a', 'pcm_s16le', '-shortest']); // screen recordings
run('mov-aac-rotated.mov', [...V, ...A(), ...GATE, ...H264, '-metadata:s:v', 'rotate=90', '-c:a', 'aac', '-shortest']); // iPhone portrait
run('mov-hevc-aac.mov', [...V, ...A(), ...GATE, '-c:v', 'libx265', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest']);
run('mp4-mp3.mp4', [...V, ...A(), ...GATE, ...H264, '-c:a', 'libmp3lame', '-shortest']);
run('mp4-ac3.mp4', [...V, ...A(), ...GATE, ...H264, '-c:a', 'ac3', '-shortest']); // Android Dolby
run('mkv-opus.mkv', [...V, ...A(), ...GATE, ...H264, '-c:a', 'libopus', '-shortest']);
run('webm-vp9-opus.webm', [...V, ...A(), ...GATE, '-c:v', 'libvpx-vp9', '-b:v', '200k', '-c:a', 'libopus', '-shortest']);
// Two audio tracks: first AC-3 (often not decodable natively), second AAC.
run('mov-two-tracks.mov', [...V, ...A(220), ...A(), '-filter_complex', "[2:a]volume='if(gte(t,1),6,0)':eval=frame[b]", '-map', '0:v', '-map', '1:a', '-map', '[b]', ...H264, '-c:a:0', 'ac3', '-c:a:1', 'aac', '-shortest']);
// iPhone-style: the primary track uses a codec nobody can decode here (Apple 'apac' spatial audio),
// the second one is AAC. Built as AAC+AAC, then the first sample entry's fourcc is patched.
run('mov-unknown-first.mov', [...V, ...A(220), ...A(), '-filter_complex', "[2:a]volume='if(gte(t,1),6,0)':eval=frame[b]", '-map', '0:v', '-map', '1:a', '-map', '[b]', ...H264, '-c:a', 'aac', '-shortest']);
try {
  const b = readFileSync(f('mov-unknown-first.mov'));
  const moov = b.indexOf('moov');
  const at = b.indexOf('mp4a', moov);
  if (moov < 0 || at < 0) throw new Error('no mp4a sample entry');
  b.write('apac', at, 'latin1');
  // Also make the ES descriptor's object type unknown so no decoder can guess AAC from it.
  const esds = b.indexOf('esds', at);
  let k = b.indexOf(0x04, esds + 8); // DecoderConfigDescriptor tag
  k++;
  while (b[k] & 0x80) k++; // variable-length size
  k++;
  b[k] = 0xfe; // objectTypeIndication: "no object type specified"
  writeFileSync(f('mov-unknown-first.mov'), b);
} catch (e) {
  console.warn('patch failed', e);
}
run('mp4-no-audio.mp4', [...V, ...H264]);
// Long video (6 min) with a tone burst at 4:00 to exercise windowed extraction.
run('long-6min.mp4', ['-f', 'lavfi', '-i', 'color=c=gray:s=160x120:r=10:d=360', '-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=44100:duration=360', '-af', "volume='if(between(t,240,241),6,0)':eval=frame", ...H264, '-c:a', 'aac', '-b:a', '64k', '-shortest']);
// AMR-NB 3GP (old Android) — expected to be reported as unsupported codec if no decoder.
run('3gp-amr.3gp', [...V, '-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=8000:duration=3', ...GATE, ...H264, '-c:a', 'libopencore_amrnb', '-ar', '8000', '-ac', '1', '-shortest']);
// Performance fixture: 10 s, 1280x720 @30, H.264 + AAC stereo, moving content.
run('perf-720p-10s.mp4', ['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=10', '-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=48000:duration=10', ...H264, '-preset', 'fast', '-c:a', 'aac', '-ac', '2', '-shortest']);
console.log('audio fixtures:', ok.join(', '));
