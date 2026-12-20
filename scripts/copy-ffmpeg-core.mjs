// Copies the self-hosted FFmpeg.wasm cores (public/ffmpeg) and ONNX Runtime WASM (public/ort) so they are served
// from the same origin (no CDN, no remote processing).
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const targets = [
  ['@ffmpeg/core/dist/esm', 'public/ffmpeg/st', ['ffmpeg-core.js', 'ffmpeg-core.wasm']],
  ['@ffmpeg/core-mt/dist/esm', 'public/ffmpeg/mt', ['ffmpeg-core.js', 'ffmpeg-core.wasm', 'ffmpeg-core.worker.js']],
  // ONNX Runtime (WASM backend) for local background removal.
  ['onnxruntime-web/dist', 'public/ort', ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']],
];
for (const [pkg, out, files] of targets) {
  const src = join(root, 'node_modules', pkg);
  if (!existsSync(src)) {
    console.warn(`[copy-ffmpeg-core] missing ${pkg}, skipping`);
    continue;
  }
  mkdirSync(join(root, out), { recursive: true });
  for (const f of files) {
    if (existsSync(join(src, f))) cpSync(join(src, f), join(root, out, f));
  }
  console.log(`[copy-ffmpeg-core] ${pkg} -> ${out}`);
}
