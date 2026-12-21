// Transparent stickers and the MP4 fill, decoded from the downloaded files.
//
// The fixture is a portrait clip (it leaves see-through margins in a square sticker without a
// background) that contains pure white, also along its own left and right edges, a white square
// that moves, and a 440 Hz tone. Geometry in the 512×512 sticker: the clip spans x 112..400; its
// white edge strips are x 112..136 and 376..400; the white block is x 206..306, y 40..100.
import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { OUT, openApp, saveDownload } from './helpers';
import { decodeAudio, ffmpegPath, pngPixel, probe, tonePower } from './media';

const FIXTURE = 'transparency/portrait-white.mp4';
const sha = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex');

test.skip(({ browserName }) => browserName !== 'chromium', 'ImageDecoder and the encoder path are checked in Chromium');

async function loadFixture(page: Page) {
  await openApp(page);
  await page.getByTestId('file-input').setInputFiles(join('fixtures', FIXTURE));
  await expect(page.getByTestId('stage-canvas')).toBeVisible();
  await expect(page.getByTestId('busy')).toHaveCount(0, { timeout: 30_000 });
}

async function openSheet(page: Page) {
  await page.getByTestId('primary-export').click();
  await expect(page.getByTestId('export-sheet')).toBeVisible();
}

/** Every frame of a WebP, decoded in the page; for each, the RGBA of the given points. */
async function webpPixels(page: Page, file: string, points: [number, number][], over?: string) {
  const b64 = readFileSync(file).toString('base64');
  return page.evaluate(
    async ({ b64, points, over }) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const ID = (globalThis as unknown as { ImageDecoder: new (o: object) => { tracks: { ready: Promise<void>; selectedTrack: { frameCount: number } }; decode(o: object): Promise<{ image: VideoFrame }> } }).ImageDecoder;
      const dec = new ID({ data: bytes, type: 'image/webp' });
      await dec.tracks.ready;
      const n = dec.tracks.selectedTrack.frameCount;
      const c = new OffscreenCanvas(512, 512);
      const g = c.getContext('2d', { willReadFrequently: true })!;
      const frames: number[][][] = [];
      for (let i = 0; i < n; i++) {
        const { image } = await dec.decode({ frameIndex: i });
        g.clearRect(0, 0, 512, 512);
        if (over) {
          g.fillStyle = over;
          g.fillRect(0, 0, 512, 512);
        }
        g.drawImage(image, 0, 0);
        image.close();
        frames.push(points.map(([x, y]) => [...g.getImageData(x, y, 1, 1).data]));
      }
      return frames;
    },
    { b64, points, over },
  );
}

/** One MP4 frame (at `t` seconds) as RGB at the given points, decoded by FFmpeg. */
function mp4Pixels(file: string, t: number, points: [number, number][]) {
  const png = join(OUT, `${createHash('md5').update(file + t).digest('hex').slice(0, 8)}-frame.png`);
  execFileSync(ffmpegPath as unknown as string, ['-v', 'error', '-y', '-ss', String(t), '-i', file, '-frames:v', '1', png]);
  return points.map(([x, y]) => pngPixel(png, x, y));
}

const MARGIN: [number, number][] = [
  [40, 256],
  [470, 256],
  [40, 20],
  [470, 490],
];
const WHITE_IN: [number, number][] = [
  [124, 256], // left white strip of the clip
  [388, 256], // right white strip
  [256, 70], // white block
];
const BLUE_IN: [number, number] = [256, 200];

test('a transparent project offers a real transparent sticker, and its WebP keeps alpha in every frame', async ({ page }) => {
  await loadFixture(page);
  await openSheet(page);
  // The offer comes before any encoding, and names what an MP4 cannot do.
  await expect(page.getByTestId('transparent-offer')).toBeVisible();
  await expect(page.getByTestId('workflow-transparent')).toBeVisible();
  await page.getByTestId('workflow-transparent').click();
  await expect(page.getByTestId('export-spec')).toContainText('WebP 512×512');
  await page.getByTestId('export-run').click();
  await expect(page.getByTestId('transparent-result')).toBeVisible({ timeout: 150_000 });
  await expect(page.getByTestId('transparent-contents')).toContainText('WebP');

  const webp = await saveDownload(page, 'download-webp', 'transparent');
  const m4a = await saveDownload(page, 'download-m4a', 'transparent');
  expect(webp).toMatch(/-sticker\.webp$/);
  expect(m4a).toMatch(/-sound\.m4a$/);

  // Container: animated, 512², alpha flag, a transparent background hint, no metadata, within limits.
  const bytes = readFileSync(webp);
  expect(bytes.length).toBeLessThanOrEqual(500 * 1024);
  expect(bytes.includes(Buffer.from('EXIF')) || bytes.includes(Buffer.from('XMP '))).toBe(false);
  const anim = bytes.indexOf(Buffer.from('ANIM'));
  expect(anim).toBeGreaterThan(0);
  expect(bytes.readUInt32LE(anim + 8), 'background hint is fully transparent').toBe(0);
  const vp8x = bytes.indexOf(Buffer.from('VP8X'));
  expect(bytes[vp8x + 8] & 0x10, 'alpha flag').toBe(0x10);

  // Pixels: every frame. Margins are see-through; white inside the picture stays opaque white.
  const frames = await webpPixels(page, webp, [...MARGIN, ...WHITE_IN, BLUE_IN, [196, 324]]);
  expect(frames.length).toBeGreaterThan(20);
  for (const [i, f] of frames.entries()) {
    for (const m of f.slice(0, 4)) expect(m[3], `frame ${i}: margin alpha`).toBeLessThanOrEqual(2);
    for (const w of f.slice(4, 7)) {
      expect(w[3], `frame ${i}: white stays opaque`).toBe(255);
      expect(Math.min(w[0], w[1], w[2]), `frame ${i}: white stays white`).toBeGreaterThan(230);
    }
    const blue = f[7];
    expect(blue[3]).toBe(255);
    expect(blue[2]).toBeGreaterThan(blue[0] + 60);
  }
  // It moves: the square passes the probe point in some frames and not in others.
  const sq = frames.map((f) => f[8][0] > 200);
  expect(sq.some(Boolean) && sq.some((x) => !x)).toBe(true);

  // Composited over a dark and a bright background: margins show that background, white stays white.
  for (const over of ['#000000', '#ffd400']) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(over.slice(i, i + 2), 16));
    const comp = await webpPixels(page, webp, [...MARGIN, ...WHITE_IN], over);
    for (const f of [comp[0], comp[Math.floor(comp.length / 2)], comp[comp.length - 1]]) {
      for (const m of f.slice(0, 4)) expect(m.slice(0, 3)).toEqual([r, g, b]);
      for (const w of f.slice(4)) expect(Math.min(w[0], w[1], w[2])).toBeGreaterThan(230);
    }
  }

  // The sound is its own file: AAC, ~3 s, the fixture's 440 Hz tone.
  const p = probe(m4a);
  expect(p.streams.map((s) => s.codec_type)).toEqual(['audio']);
  expect(p.streams[0].codec_name).toBe('aac');
  expect(Math.abs(Number(p.format.duration) - 3)).toBeLessThan(0.2);
  const pcm = decodeAudio(m4a);
  expect(tonePower(pcm, 440)).toBeGreaterThan(20 * tonePower(pcm, 1000));
});

test('the in-app preview plays the transparent picture in step with its sound', async ({ page }) => {
  await loadFixture(page);
  await openSheet(page);
  await page.getByTestId('workflow-transparent').click();
  await page.getByTestId('export-run').click();
  await expect(page.getByTestId('transparent-result')).toBeVisible({ timeout: 150_000 });
  const player = page.getByTestId('alpha-player');
  await expect(player).toHaveAttribute('data-mode', 'decoder');
  // The checkerboard is only the preview's backdrop: switching it changes nothing in the file.
  await page.getByTestId('preview-backdrop-dark').click();
  await page.getByTestId('transparent-play').click();
  await expect(player).toHaveAttribute('data-playing', '1');
  const samples: { frame: number; clock: number; audio: number }[] = [];
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(180);
    samples.push(
      await player.evaluate((el) => ({
        frame: Number(el.getAttribute('data-frame')),
        clock: Number(el.getAttribute('data-clock')),
        audio: (el.querySelector('audio') as HTMLAudioElement).currentTime * 1000,
      })),
    );
  }
  const moving = samples.filter((s) => s.clock > 100 && s.clock < 2900);
  expect(moving.length).toBeGreaterThan(5);
  for (const s of moving) {
    // The picture follows the sound's clock: the frame on screen is the one for that moment (15 fps).
    expect(Math.abs(s.clock - s.audio)).toBeLessThan(120);
    expect(Math.abs(s.frame - Math.floor(s.clock / (1000 / 15)))).toBeLessThanOrEqual(2);
  }
  await expect(player).toHaveAttribute('data-playing', '0', { timeout: 6000 });
});

test('MP4 from a transparent project: preview the fill, colour/blur/crop are exact, undo works, no stale result', async ({ page }) => {
  await loadFixture(page);
  await openSheet(page);
  await page.getByTestId('workflow-video').click();
  const fill = page.getByTestId('video-fill');
  await expect(fill).toBeVisible();
  // Crop to fill shows the kept area and can be undone.
  await page.getByTestId('fill-cover').click();
  await expect(page.getByTestId('opaque-preview')).toHaveAttribute('data-mode', 'cover');
  await expect(page.getByTestId('cover-outline')).toBeVisible();
  await page.getByTestId('fill-undo').click();
  await expect(page.getByTestId('opaque-preview')).toHaveAttribute('data-mode', 'color');

  // A chosen colour: the MP4's margins are exactly that colour; white inside is still white.
  await fill.getByRole('button', { name: /#ff6b6b/ }).click();
  const canvasMargin = await page.getByTestId('opaque-canvas').evaluate((c: HTMLCanvasElement) => [...c.getContext('2d')!.getImageData(20, 128, 1, 1).data]);
  expect(canvasMargin.slice(0, 3)).toEqual([255, 107, 107]);
  await expect(page.getByTestId('export-spec')).toContainText('#ff6b6b');
  await page.getByTestId('export-run').click();
  await expect(page.getByTestId('export-done')).toBeVisible({ timeout: 150_000 });
  const red = await saveDownload(page, 'download-mp4', 'fill-color');
  const [m1, w1, b1] = mp4Pixels(red, 1, [[40, 256], [124, 256], BLUE_IN]);
  expect(Math.abs(m1[0] - 255) + Math.abs(m1[1] - 107) + Math.abs(m1[2] - 107)).toBeLessThan(30);
  expect(Math.min(...w1.slice(0, 3))).toBeGreaterThan(215);
  expect(b1[2]).toBeGreaterThan(b1[0] + 50);

  // Blur: the margins come from the picture itself (blue-ish, not white, not the colour).
  await page.getByTestId('export-another').click();
  await page.getByTestId('workflow-video').click();
  await page.getByTestId('fill-blur').click();
  await expect(page.getByTestId('export-spec')).not.toContainText('#ff6b6b');
  await page.getByTestId('export-run').click();
  await expect(page.getByTestId('export-done')).toBeVisible({ timeout: 150_000 });
  await expect(page.getByTestId('export-reused'), 'a changed fill is never served from the cache').toHaveCount(0);
  const blur = await saveDownload(page, 'download-mp4', 'fill-blur');
  expect(sha(blur)).not.toBe(sha(red));
  const [m2] = mp4Pixels(blur, 1, [[40, 256]]);
  expect(Math.abs(m2[0] - 255) + Math.abs(m2[1] - 107)).toBeGreaterThan(60);
  expect(m2[2]).toBeGreaterThan(m2[0]);

  // Crop to fill: the picture covers the square (blue where the margin was).
  await page.getByTestId('export-another').click();
  await page.getByTestId('workflow-video').click();
  await page.getByTestId('fill-cover').click();
  await page.getByTestId('export-run').click();
  await expect(page.getByTestId('export-done')).toBeVisible({ timeout: 150_000 });
  const cover = await saveDownload(page, 'download-mp4', 'fill-cover');
  const [m3, edge] = mp4Pixels(cover, 1, [[100, 256], [20, 256]]);
  expect(m3[2]).toBeGreaterThan(m3[0] + 50);
  expect(Math.min(...edge.slice(0, 3))).toBeGreaterThan(215); // the clip's own white edge, enlarged

  // The project itself stays transparent: the transparent sticker is still offered.
  await page.keyboard.press('Escape');
  await openSheet(page);
  await expect(page.getByTestId('workflow-transparent')).toBeVisible();
});

test('an opaque project shows no transparent offer and no fill choice', async ({ page }) => {
  await loadFixture(page);
  await page.getByTestId('tab-background').click();
  await page.getByTestId('bg-solid').click();
  await openSheet(page);
  await page.waitForTimeout(500);
  await expect(page.getByTestId('transparent-offer')).toHaveCount(0);
  await expect(page.getByTestId('workflow-transparent')).toHaveCount(0);
  await expect(page.getByTestId('video-fill')).toHaveCount(0);
});
