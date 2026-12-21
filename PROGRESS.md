# PROGRESS — Radda (ردّة)

## v1 (done)
Import → edit → square H.264/AAC MP4, PNG+M4A, advanced WebP+Opus; library; guides; 44 E2E passing on Chromium/WebKit (desktop + phone emulation). No physical device / WhatsApp test.

# Radda 2.0

## Phase 1a — audio extraction ✅
**Root cause** (reproduced in Chromium with `fixtures/audio/*`): `decodeAudioData` was the only automatic path and it throws the same `EncodingError` for "no audio track", "codec not supported" (AC-3, AMR), and "first track unsupported, second fine". Files >300 MB were rejected outright; the manual FFmpeg fallback copied the whole file into memory, never selected a stream and capped at 120 s.
**Fix** — `src/lib/audioExtract.ts` (new):
- Real stream inspection (mediabunny demuxer: container, every audio track, codec, channels, rate, WebCodecs decodability; FFmpeg `-i` stream list as second opinion, fourcc for unknown codecs e.g. `apac`).
- Primary track first by every route: WebCodecs (interval only) → browser decoder (≤150 MB) → FFmpeg with the file **mounted (WORKERFS), not copied**, `-map 0:a:k`, `-ss/-t` interval → then the other tracks.
- Outcomes `ok / none / unsupported(codec) / failed` + diagnostics (tracks, attempts, ms, window).
- Runs automatically in the background after the video opens; progress, cancel, retry, "try local decoder", technical details in the Audio panel. Original stays selected unless the user picks another sound; export is blocked (with retry / "no sound") until it is ready — never silently exported silent.
- Long videos (>120 s): only a 75 s window is decoded (`Pcm.start`), re-extracted when the trim leaves it.
- Imported audio / mic takes use the same engine. Old `decodeAudio` / `extractAudioWav` removed (replaced).
- Also fixed: trim edits made before extraction finished did not move the linked audio; typing a start beyond the end now moves the selection (long videos were untrimmable by fields).
**Evidence** `tests/e2e/audio.spec.ts` (Chromium): MOV pcm_s16le, MOV aac rotated, MP4 mp3, MKV opus, WebM vp9/opus, MP4 AC-3 (ffmpeg), 3GP AMR (ffmpeg), 2-track MOV → primary AC-3 track used, `apac`-first MOV → track 2 used, no-audio MP4 → "no audio" (not "unreadable"), 6-min video window → tone at **0.500 s** in export. All exported onsets 1.000 ± 0.025 s. WebKit (Playwright/Windows): imported-sound tests pass; video tests skipped — that WebKit build cannot play any video (even H.264), not a Safari limitation.

## Phase 1b — export speed ✅
- **WebCodecs fast path** (mediabunny `Output` + hardware/browser H.264 + AAC, fast start, no metadata, frames converted to **limited-range I420 BT.601** because Chromium's encoder otherwise wrote `yuvj420p`). FFmpeg x264 is the fallback and the "Maximum quality" engine.
- **Frame reader** (`src/lib/frames.ts`): decodes the selected interval once in order instead of one `<video>` seek per frame (also used by FFmpeg and WebP paths).
- Encoder: Cache Storage for the 30 MB core (downloaded once per device), background preload when a photo is opened or when the export sheet needs it (not on Save-Data), instance reused, MT→ST fallback + MT stall watchdog + new 90 s single-thread no-progress watchdog, load timeout 90 s.
- Presets Fast (24 fps WebCodecs) / Balanced (30 fps WebCodecs→x264 veryfast) / Maximum (x264 medium crf 17). Real elapsed + ETA (shown only after measurable progress), stage timings, engine shown. Unchanged re-export reuses the previous files; one job at a time.
**Measured** (`tests/e2e/perf.spec.ts`, headless Chromium on this PC, no GPU; `docs/perf/*.json`; "before" = same code forced to the v1 path `?encoder=ffmpeg&frames=seek`):
| case | before | after |
|---|---|---|
| 720p 10 s video, 5 s selection – cold | 25.4 s | 2.2 s |
| same – warm (after an edit) | 24.8 s | 2.4 s |
| 3 s example – cold / warm | 5.9 / 5.3 s | 3.7 / 3.6 s |
| unchanged re-export | full re-encode | 0.3 s (reuse) |
| photo PNG+M4A+MP4 – cold, no cache / cached core / preloaded / warm | — | 1.5 / 1.0 / 0.5 / 0.3 s |
FFmpeg path alone with the frame reader: video 6.4 s (from 24.8 s). The example is bound by the software H.264 encoder of headless Chromium (2.6 s of 3.6 s); real devices use hardware encoders.
**Tests**: presets (x264 for max, 24 fps for fast, all yuv420p, flash/beep 1.000 s), forced FFmpeg fallback, reuse → change → cancel → retry.

## Phase 1c — text layer transforms ✅
Root causes of "text drag broken": (1) the Image-tab eraser/restore tool stayed active in other tabs, so dragging text painted the mask; (2) tight hit boxes with no finger minimum, a miss panned the photo; (3) no rotation/resize/lock/hide, hit test ignored rotation; (4) mobile layout changes mid-gesture (keyboard closing) moved the canvas under the finger; (5) coalesced final pointer moves were lost on release (WebKit).
Fix: `src/lib/layers.ts` (snap/align/reorder/duplicate), `compose.ts` CaptionBox {cx,cy,w,h,rot} + rotated `hitCaption` (44 CSS px finger target), Stage rewrite: DOM selection overlay with 4 corner resize + rotate handles (Shift = 15° steps, snaps near 45°), centre/edge/other-layer snapping guides (Alt disables), two-finger pinch scales+rotates a selected text, wheel resizes selected text, double-click/Enter edits, arrows nudge 1 px (Shift 10), Delete, Ctrl+D, Esc; gesture-start rect; release applies final position; small boxes put handles outside. App forces `move` outside the Image tab. TextPanel: layer list (hide/lock/forward/back), align ×6, rotation slider, duplicate. Caption gained optional `rotation/locked/hidden` (old projects load unchanged).
Files: src/lib/{layers,compose,types}.ts, src/components/{Stage,TextPanel}.tsx, src/App.tsx, src/i18n.tsx, tests/unit/layers.test.ts, tests/e2e/layers.spec.ts, tests/e2e/media.ts, playwright.config.ts.
Evidence: unit 47 passed; layers.spec 13 passed on chromium-desktop + chromium-phone (CDP touch) + webkit-desktop, twice in a row. Preview vs exported PNG after drag+resize+rotate 90°: mean diff 0, max 0 (ar and en).

## Phase 2 — UI/UX redesign ✅
Done: theme tokens (`src/index.css`, dark graphite/emerald default + light; `src/lib/theme.ts`; inline pre-paint script in index.html), new original logo (Logo.tsx, public/icon.svg), desktop = top bar (logo, name, undo/redo, save, new, library, theme, settings, export) + tool rail (Media/Text/Audio/Layers) + inspector + workspace (view zoom 50–300 %, fit, preview backdrop checker/dark/light, full screen where supported), timeline with ruler, track labels, 1–6× zoom with scroll, playhead marker; phone = canvas, compact transport, 4-tool bar with collapse, overflow menu, persistent export. New LayersPanel (text layers + base layer). Tools of later phases (crop, background, effects, stickers, templates) are added to the rail only when they work (rule 8).
Files: src/index.css, src/lib/theme.ts, index.html, public/icon.svg, src/components/{Logo,Workspace,Timeline,TextPanel,Stage,ui}.tsx, src/App.tsx, src/i18n.tsx, tests/e2e/ui.spec.ts.
Bugs found by the new tests and fixed: overflow menu rendered behind the canvas (header blur created a stacking context → `relative z-30`); WebKit coalesced timeline drag moves (release now applies the final position).
Deferred with reason: timeline split/delete needs multiple audio clips → Phase 5. Tooltips = native `title` + `aria-label` on every icon control (test asserts no unnamed controls).
Evidence: full E2E after redesign 82 passed / 0 failed; ui+smoke+layers on 4 projects 53 passed; screenshots in docs/screens (desktop/phone × dark/light) reviewed.
Devices: only Playwright engines on Windows (Chromium desktop + Pixel-class emulation, WebKit desktop + iPhone emulation). No physical phone tested.

## Phase 3 — visual editing ✅
- Tools rail: Media · Background · Effects · Text · Elements · Audio · Layers (phone: scrollable tool row).
- Media: fit/fill, zoom, rotate, flip, picture opacity, crop editor (free/square/original, corner + move drag) → `edit.crop`.
- Background: automatic removal for still pictures — U²-Net small (`public/models/u2netp.onnx`, 4.6 MB, Apache-2.0, see README there) on onnxruntime-web 1.20.1 (MIT, WASM self-hosted in `public/ort`) in a Web Worker → editable keep-mask (undoable). Measured on this PC: first run ~0.9–1.3 s incl. model load, warm runs ~0.35 s. Manual erase/restore with size + hardness (soft dabs). Sticker backgrounds: transparent, solid, gradient, blur, custom image.
- Video background removal: investigated, **not offered**. ~0.35 s/frame on a fast desktop CPU → 3 s @ 30 fps ≈ 30 s, several minutes on phones; u2netp has no temporal consistency so edges flicker frame to frame. The panel says automatic removal is for still pictures; video/GIF users get the eraser.
- Effects: presets + brightness/contrast/saturation/exposure/temperature/hue/sharpness/blur/grayscale/vintage (`src/lib/adjust.ts`), outline, shadow, glow — all in the shared `drawComposition`, so preview == export.
- Elements: 9 original vector shapes (`src/lib/shapes.ts`) + reaction emojis (device emoji font) as layers with move/resize/rotate/opacity/order.
- Storage fix: WebKit private sessions reject Blobs in IndexedDB → projects store Blobs as ArrayBuffers (`packBlobs`/`unpackBlobs`); old records read unchanged.
- Old projects open with Phase 3 defaults (tested).
- Files: App.tsx, Stage.tsx, ImagePanel.tsx, BackgroundPanel.tsx, EffectsPanel.tsx, ElementsPanel.tsx, CropEditor.tsx, AutoRemove.tsx, TextPanel.tsx, lib/{types,compose,adjust,shapes,segment,storage,errors,export}.ts, workers/segment.worker.ts, state/editor.tsx, i18n.tsx, scripts/{make-fixtures,copy-ffmpeg-core}.mjs.
- Tests: unit adjust (6), storage (2); e2e visual.spec.ts (auto-remove subject/backdrop/undo, video still-only note, soft eraser alpha, crop, effects+shapes preview==export mean 0, opacity + bg image, old project) on chromium + webkit desktop.

## Phase 4 — typography ✅
- Fonts (all free, served with the app, each face downloads only when used): Tajawal, Cairo, Changa, Lalezar, Reem Kufi, Amiri (Arabic+Latin), Bangers, Anton, Permanent Marker (Latin). Bold/regular map to real weights (no fake bold); italic (Amiri has a true italic, others are slanted by the browser).
- Local font import (TTF/OTF/WOFF/WOFF2 ≤ 15 MB) via FontFace; stored in the project (`edit.fonts`, packed for IndexedDB) and restored after reload. Junk files get a clear error.
- Styles per text layer: size, colour or gradient (2 colours + angle), outline, shadow (colour/blur/offset), glow, letter spacing, line spacing, line alignment (left/centre/right), multiline, text box (colour/opacity/padding/rounding), opacity, rotation, multiple layers.
- Arabic stays connected: letter spacing for Arabic stretches joins with kashida (`kashida()` in `src/lib/motion.ts`; keeps لا ligature and vowel marks); Latin is spaced per grapheme.
- Timing + animation for every layer kind (text, shapes, emojis): start/end, entrance Fade/Pop/Slide/Zoom/Bounce (+ optional reverse on exit), continuous Shake/Pulse. One function (`layerState`) drives preview, chat preview and every export. Timeline shows a bar per layer (drag body/ends; one undo step).
- Export: a still picture with timed/animated layers is now rendered per frame (MP4, animated WebP); PNG/static WebP draw layers at rest.
- While paused, the selected layer is drawn at rest (faded if outside its window) so it can be edited; the panel says so.
- Files: lib/{fonts,motion,compose,export,types,errors}.ts, components/{TextStyle,TextPanel,ElementsPanel,Timeline,Stage,ChatPreview,ui}.tsx, App.tsx, i18n.tsx, index.css.
- Tests: unit motion.test.ts (13: timing, easing, loops, kashida, font resolution); e2e typography.spec.ts (style parity mean 0, kashida keeps "محمد" one connected shape while 57% wider, timed fade-in decoded from the MP4, timeline bar drag + undo, font import/persist/reject) on chromium + webkit desktop.

## Phase 5 — audio studio ✅
- Model: `edit.audio` stays the main sound (v1 projects unchanged, still linked to video trimming); `edit.tracks` holds extra sound layers. Every track: region (start/end in the clip), position, volume, fades, loop, speed (0.5–2×, pitch kept), pitch (±12 semitones, duration kept), bass/treble shelves, normalise (−1 dBFS), noise reduction, voice effects (robot, deep, high, echo, reverb, distortion, telephone; combinable), mute/solo.
- One mixer (`renderProjectMix`) feeds the preview player, the silence check and every export, so what is heard is what is exported. Unprocessed tracks use the v1 sample-exact path; processed tracks go through `src/lib/dsp.ts` (FFT/STFT, spectral-subtraction denoise, WSOLA stretch, RBJ biquads, Freeverb-style reverb, feedback echo), cached per processing settings so volume/fade/position changes are instant.
- Effect library: effects are now added as layers at the playhead (no longer replace the main sound). "Add an audio file as a layer". Split at playhead, delete, mute/solo in the layer list; timeline shows each layer as a bar with its waveform (drag body = move, ends = trim; one undo step).
- Speed is disabled for the original sound while it is linked to the video (would break sync; the panel says so).
- Measured on this PC (10 s @ 48 kHz): denoise ~300 ms, pitch ~100 ms, speed ~125 ms, robot ~60 ms, reverb ~30 ms. Runs on the main thread when the mix is rebuilt (on play/export) → candidate for a worker in Phase 8.
- Files: lib/{dsp,audioMix,export,types}.ts, state/editor.tsx, components/{SoundLayers,AudioPanel,Timeline,ExportSheet}.tsx, App.tsx, i18n.tsx.
- Tests: unit dsp.test.ts (15: FFT, stretch keeps pitch, ±12 st, denoise ≥8 dB on noise floor with tone kept, EQ bands, echo/reverb/telephone/robot/distortion, normalise, multi-layer placement, mute/solo, region end, processed onset, volume without reprocessing); e2e studio.spec.ts (layer + mute/solo in decoded MP4, split/delete/move, pitch −12 → 750 Hz and echo saved/restored) on chromium + webkit desktop.
- Results: vitest 82 passed; full E2E 126 passed / 35 skipped / 1 failed → fixed (WebKit: trim handles covered a 0.15 s layer bar; handles now min(10px, 22%)), studio.spec re-run 6/6 on chromium + webkit desktop; lint/tsc clean; build OK.

## Phase 6 — library and templates ✅
- IndexedDB v2 (adds a `drafts` store; v1 projects untouched and verified by an upgrade test). Connection closes itself when another tab upgrades/deletes the DB (`blocking`).
- Draft recovery: unsaved work is autosaved locally (source + sounds written once per session, edit 1.2 s after the last change). Start screen offers "Continue / Discard"; saving or closing drops the draft. Restored draft stays "unsaved" and saves into the project it came from.
- Library: search (name/collection/file), filters (all, favourites, photos/videos/animated, each collection), sort (newest/name/size), favourite star, collections (datalist of existing names), per-project size, rename/duplicate/delete, storage usage bar, persistent-storage request, backup to one `.raddabackup` file (header + JSON + raw media) and restore (never overwrites; identical projects skipped; bad files refused with a message). Favourite/collection survive re-saving. Start screen shows the 4 most recent projects.
- Templates (8, original): funny, laughing, angry, Arabic meme, gaming, birthday, animated captions, chat reaction. Art is drawn with canvas paths in `lib/templates.ts` (no emoji glyphs, no outside images); sounds are the built-in synthesised effects with pitch/voice settings; captions use the bundled OFL fonts and Phase 4 animations. "New sticker" creates a normal editable project (art as PNG layer); "Add to my sticker" adds the captions + sound layers to the open project in one undo step.
- Root-cause fix found by the new tests: opening a project while another was open crashed the app (old bitmap closed before the new source was on screen, and a synchronous re-render drew it). Old sources are now released in an effect after the new one is shown.
- Files: lib/{storage,templates,errors}.ts, state/editor.tsx, components/{Library,Templates,StartExtras}.tsx, App.tsx, i18n.tsx.
- Results: full E2E 139 passed / 35 skipped / 0 failed; lint/tsc clean; build OK.
- Tests: unit storage (+2: bytesIn, backup refusal) → vitest 84; e2e library.spec.ts (6) on chromium + webkit desktop: template export (pitch +7 → 1498 Hz measured), add-to-sticker + undo, draft recovery across reload, favourites/collections/search/sort/backup/delete/restore/re-restore/bad file, DB v1→v2.

## Phase 7 — export system ✅
- Formats in one list: WhatsApp MP4 (unchanged path), PNG + M4A (photos), transparent PNG (moving sticker: the frame at the playhead), static WebP (≤100 KB), animated WebP (≤500 KB, 15→8 fps / quality steps), sound only (M4A AAC, Ogg Opus mono loudness-normalised, WAV PCM — WAV needs no encoder), pack assets (WebP + Opus + new 96×96 tray PNG ≤50 KB, with a limits report).
- "What will be exported" panel per format: size, fps, duration, sound codec, limit, matte colour; sizes before encoding are labelled approximate (WAV exact). After export: the real numbers (WebP bytes/limit/frames/fps/quality; MP4 engine/fps/size/timings).
- Final preview plays/shows the exported file itself (object URL, revoked on change), so preview = output.
- Re-export without re-encoding: finished results are cached per format + settings + edit; the same request reuses the files ("same files" note).
- Recent exports of this visit (memory only, 8 max): save or share again.
- Save instructions per format (iPhone/Android). Silence check only for formats with sound.
- Bug found by testing and fixed: the result view followed the currently selected format, not the one that produced the files (download row vanished if the choice changed during an export).
- WhatsApp/stickers review (README, Android/iOS READMEs, wiki Sticker-Sounds, Dec 2026): packs are added only by native apps (Android intent `ENABLE_STICKER_PACK` + ContentProvider; iOS pasteboard JSON + `whatsapp://stickerPack`); no web path is documented → Radda keeps the file workflow. Specs confirmed: 512×512, static ≤100 KB, animated ≤500 KB, frame ≥8 ms, ≤10 s, tray 96×96 ≤50 KB, 3–30 stickers/pack, no static/animated mix; sounds: Ogg Opus (.opus, no timestamp gaps) or AAC .m4a (no edit list), ≤256 KB, ≤10 s, mono + normalised loudness recommended — Radda's Opus/M4A settings already follow these.
- Files: lib/{export,recentExports}.ts, components/ExportSheet.tsx, i18n.tsx.
- Results: full E2E 142 passed / 35 skipped / 1 failed → a fragile assertion in export.spec (`.or()` matched both the sheet and the cancel note); fixed in the test.
- Tests: e2e formats.spec.ts (2): PNG transparency + reuse, static WebP RIFF/512/≤100 KB, M4A/Opus/WAV decoded (codec, mono, 3 s, 1500 Hz tone, exact WAV size), recent exports + re-download; animated WebP (45 frames @15 fps, 297 KB), PNG at two playhead positions differ, pack assets with 96×96 tray within limits.

## Phase 8 — audit ✅
Findings and fixes (each with a test where it can be observed):
- Main-thread DSP: while playing, every pitch/denoise/voice change re-mixed synchronously (up to ~300 ms for 10 s @ 48 kHz). Now `pendingProcessing` sends the missing regions to `workers/dsp.worker.ts` (same `processSamples` code, transferable buffers); the player switches to the new mix when the worker result is cached. Exports always mix current settings (anything not yet cached is computed in place). Unit test: worker job == mixer output, bit-exact; E2E: worker loaded after enabling a voice effect.
- Blank page on render errors: root `ErrorBoundary` with a recovery screen (reload → draft banner → continue). E2E simulates a drawing failure and recovers the named draft.
- Use-after-close of source bitmaps when switching projects (found in Phase 6) — sources are disposed after the new one is on screen.
- Object URLs: all creators revoke (thumbs, recorder take, downloads after 60 s, preview video). Export result preview stayed mounted after the sheet closed → now unmounted on close (E2E counts live media URLs: back to baseline after 3 export/close cycles). FFmpeg core blob URLs are a deliberate cache.
- Memory held by idle engines: U²-Net worker released after 60 s idle; FFmpeg released after 2 min idle in low-memory mode (kept warm otherwise for fast exports).
- Export cancel → reopen race: a cancelled job held the encoder until it really stopped; reopening the sheet in that window made "Export" do nothing (silent `abort.current` guard), and the old job's late "cancelled" then replaced the new sheet. Now the next run waits for the cancelled job to settle, and results of a job that is no longer current (sheet closed by any means, or a newer run) never touch the sheet. The test now cancels the slow x264 path so cancellation always lands mid-job (3/3 repeats).
- Test robustness: the DB v1→v2 test treated `onblocked` (a notice that other connections are asked to close) as a failure; it now waits for success.
- Re-renders: the whole Timeline re-rendered every animation frame during playback; the playhead line and clock are now separate subscribers. The split-button clock in Sound layers ticks at 50 ms steps.
- iOS keyboard zoom: number fields at 15 px and the library sort select at 14 px made Safari zoom on focus; all are 16 px (E2E on Pixel 7 and iPhone 13 WebKit scans every tab and open section).
- Verified unchanged/OK: one shared AudioContext (player) + recorder closes its own; export cancellation and retry; large-file limits (limitsFor); WebKit private-mode storage (packed buffers); touch targets ≥40 px; timeline drags use pointer capture + `touch-none`.
- Files: lib/{audioMix,dspWorker,segment,ffmpeg}.ts, workers/dsp.worker.ts, state/editor.tsx, components/{ErrorBoundary,Timeline,SoundLayers,ExportSheet,Library}.tsx, main.tsx, i18n.tsx, tests/e2e/audit.spec.ts, tests/unit/dsp.test.ts.

- Results: lint/tsc clean; vitest 85/85; full E2E 151 passed / 43 skipped (project filters) / 0 failed.

## Phase 9 — final testing ✅
- `npm run lint` clean · `npm run typecheck` clean · `npm test` 10 files / 85 tests passed.
- `npm run build` OK (dist 82 MB: self-hosted FFmpeg st/mt cores + ONNX runtime + model; nothing loaded from third parties).
- Full Playwright run on the production build (chromium desktop + Pixel 7, WebKit desktop + iPhone 13 emulation): 151 passed / 43 skipped by project filters / 0 failed.
- Exported media decoded (`scripts/verify-media.mjs` over the 119 files of the final run): 46 MP4 meet WhatsApp's clip-to-sticker profile (H.264 yuv420p 512², AAC mono, fast start, ≤ limits); 8 WebP within pack limits (512², ≤100/500 KB, frame ≥8 ms, ≤10 s); M4A/Opus/WAV decode with audible sound. 2 MP4 are silent on purpose (picture without sound, after the user confirms); the `.raddabackup` is not media.
- Perf (chromium, production build): example 3 s sticker cold 3.4 s / warm 2.6 s / unchanged re-export 0.35 s (WebCodecs); a 3 s video 1.9 s.
- Screenshots reviewed (in-app browser, production build): start screen with draft banner + recents, desktop editor, phone editor, phone export result (final-file preview, download, platform steps).

## Known limits (honest)
- Not tested on physical iPhone/Android/Windows devices or inside WhatsApp: only Playwright engines (Chromium, WebKit) on Windows and the in-app browser. Real iOS Safari/Android Chrome may differ (codecs, memory, share sheet).
- WhatsApp offers no web API for adding stickers; Radda prepares files only and never claims a sticker was added or sent.
- In a hidden/background tab browsers throttle work: exports there can be much slower.
- Pack files (WebP + tray + Opus) still need a native pack app to be installed as a pack.


## Known issues / not verified
- No physical iPhone/Android test, no real WhatsApp test.
- Playwright WebKit on Windows has no video playback → video-source tests run on Chromium only.
- mediabunny chunk ~200 KB gzip, lazy-loaded.

---

# Public launch (brief of 2026-12-20)

## Launch Phase 1 — brand and site architecture ✅
- Multi-page Vite build: `index.html` = public site (React, pre-rendered at build time by the `radda-prerender` plugin → `src/site/prerender.tsx`), `studio/index.html` = existing editor. `/projects/` = copy of the studio document that opens the library. Arabic at `/…`, English at `/en/…`; `/404.html` (noindex). `base` is now `/`; FFmpeg/ORT/model URLs resolve from the site root.
- Routes: `/`, `/templates/`, `/guide/`, `/privacy/`, `/terms/`, `/about/` (+ `/en/` twins), `/studio/`, `/projects/`.
- Studio entry links: `?example=1`, `?template=<id>` (query removed after use). If an unsaved draft exists the studio asks first (`incoming-confirm`) instead of replacing it. Studio logo → site home.
- Brand: Radda mark (mint voice bubble) kept; site palette charcoal `#070a09` + emerald `#2fe0a6`, warm sticker accents; type Alexandria (display) + Readex Pro (text), both OFL variable fonts, Arabic + Latin.
- Templates: 4 new original ones (والله؟!, قطّوس, صوصو, مبروك) and a `category` on every template; 3 new synthesized effects (meow, chirp, applause). Site sticker cards render with the studio's own art, caption renderer and mixer (`src/site/stickerEngine.ts`, loaded on demand).
- WhatsApp guide text moved to `src/lib/guideCopy.ts`, shared by the studio help and `/guide/`.
- Site bundle: ~55 KB + React; the editor engine never loads on site pages.
- Tests: `tests/e2e/site.spec.ts` (routes × languages, head tags, no external requests, language/theme switches, studio links, draft protection, 404); existing tests now open `/studio/`. Result: 48 passed; the nav-anchor test waits for Phase 2 sections.

## Launch Phase 2 — premium landing ✅
- Home (`src/site/home/*`): hero (rotating phrases swap as whole phrases, so Arabic shaping/RTL stay intact; a screen-reader copy lists them all), a stylised group chat (no WhatsApp branding) and floating original SVG stickers (`src/site/art.tsx`) that play synthesized studio effects on tap (`src/site/audio.ts`); nothing sounds without a tap.
- Showcase: 12 real studio captures (`scripts/capture-showcase.mjs` → `public/showcase/{ar,en}-{step}.webp`, 18–53 KB each) in a browser frame, 6 step tabs, autoplay only while visible, pause/play.
- 9-feature bento with live CSS demos (only real features), 4-step how-it-works, playground (12 real templates, 6 categories), free-forever (no pricing), privacy (claims match the code: local processing, no analytics, local projects), 8-question accordion FAQ, final CTA.
- Fixes found in screenshot review: showcase tab row widened the grid on phones (→ `minmax(0,1fr)`), a glow overflowed by 4 px, SVG stickers collapsed inside buttons, the card play button covered captions, a trim shadow darkened its card in light theme.

## Launch Phase 3 — motion ✅
- `src/site/motion.ts`: scroll reveals (only for elements that start below the fold → no flicker, transform/opacity only → no layout shift), looping demos pause off-screen, hero parallax and magnetic buttons (mouse + capable device only), no scroll hijacking, no loading screen.
- Tiers: `prefers-reduced-motion` → `data-motion="none"` (everything still, nothing hidden, rotator stays); ≤4 cores / ≤4 GB / Save-Data → `lite` (no big animated blurs or wave bars).
- Page transitions: native cross-document View Transitions (`@view-transition`), nav stays put; ignored where unsupported.
- Tests (+5 × 4 browser projects): home never downloads the engine, hero rotation + tap-to-play + no autoplay, showcase tabs/images, features/steps/FAQ keyboard accordion, no sideways scroll at 360 px + reduced-motion behaviour. `site.spec`: 48 passed / 12 skipped by project filters.

## Launch Phase 4 — mobile-first ✅
- Site: no sideways scroll at 360/390 px (tested), mobile menu, every tap target ≥ 44 px on touch screens (footer links, logo, language button enlarged; compact again with a mouse via `pointer-fine:`), safe-area padding, 16 px inputs.
- Studio (from Radda 2.0, re-checked at 390 px): `viewport-fit=cover` + `interactive-widget=resizes-content`, focused field kept visible over the keyboard, safe-area sheet padding, full-width primary actions in the export sheet (choose → result with download, per-platform steps).

## Launch Phase 5 — WhatsApp workflow ✅
- Official docs re-read 2026-12-20 (README, Android, iOS, Sticker-Sounds wiki): **no web mechanism exists** to add stickers or open WhatsApp's sticker maker; packs need a native app. So: no "Add to WhatsApp" and no "Open WhatsApp" button (`docs/NATIVE_COMPANION.md`).
- Share: Web Share with real Files, `canShare()` first, `share()` straight from the tap, one sheet at a time (`busy`), cancel / failure / unavailable each get their own message with download still offered, and an explicit note that sharing sends an **ordinary video**, not a sticker.
- Returning from WhatsApp: the latest export is kept on the device (IndexedDB `radda-exports`, ≤ 25 MB, 7 days, replaced by the next export, deletable, removed by "clear all data"; privacy policy updated) and shown as "from an earlier visit".
- Tests (+2): share failure + double tap + "ordinary video" note; export survives reload, downloads, deletes, no network.

## Launch Phase 6 — installable app (PWA) ✅
- `public/manifest.webmanifest` (Arabic/RTL, standalone, start `/studio/`, theme `#070a09`, shortcuts Studio / My projects / Templates), icons from the logo (`scripts/make-icons.mjs`: 192, 512, maskable 512, Apple 180, favicon 32), Apple web-app meta in both documents.
- Service worker generated at build (`scripts/sw-template.js` → `dist/sw.js`, version = hash of the files it lists): installs with the site shell only (10 files); the studio's 11 files are cached only after the studio is opened; FFmpeg, ONNX Runtime, the model and user media are **never** cached by it. Pages network-first with offline fallback, hashed assets cache-first (`ignoreVary`: module scripts carry `Origin`), small runtime cache trimmed to 160 entries.
- Updates: a new worker waits; "new version ready → Update" toast on the site and in the studio (draft autosaved; the editor still asks before leaving unsaved changes); checks again when the tab returns after 30 min.
- Install: Chromium install prompt (studio menu + `/guide/#install`), iOS "Add to Home Screen" steps; the guide states the installed app gets no WhatsApp privileges, and what works offline.
- Tests `pwa.spec.ts` (chromium desktop + phone): manifest/icons/links, small first cache with no engine/models, studio + site open offline after one visit, update waits then applies, honest install copy.

## Launch Phase 7 — SEO and launch prep ✅
- Per page and language: title, description, canonical, hreflang ar/en/x-default, Open Graph + Twitter `summary_large_image` with `og-ar.png` / `og-en.png` (1200×630, drawn from the site's own art by `scripts/make-og.mjs`).
- JSON-LD that restates visible facts only: WebSite + WebApplication (free offer, no ratings/reviews) + FAQPage on home, BreadcrumbList on inner pages. `sitemap.xml` (12 URLs with alternates), `robots.txt` (studio/projects disallowed, also `noindex`). Favicons PNG/SVG, Apple touch icon, custom 404 (`noindex`).
- `vercel.json` (no framework, `npm ci`, `npm run build`, `dist`, trailing slashes): COOP/COEP/CORP, strict CSP (`script-src 'self' 'wasm-unsafe-eval'`; inline boot scripts moved to `/boot.js`), nosniff, no-referrer, DENY framing, Permissions-Policy, HSTS; cache rules (hashed assets immutable, engine 30 days, `sw.js` no-cache). The same headers drive `vite preview` (so all E2E runs under the production CSP) and generate `dist/_headers` for Netlify.
- `docs/DEPLOY.md`: Vercel/Netlify steps, `SITE_URL`, post-deploy checklist, hosts not recommended and why. Not deployed.
- Tests: metadata/JSON-LD/sitemap/robots, production headers + no inline scripts + no CSP violations + `crossOriginIsolated` in the studio.

## Launch Phase 8 — final audit ✅
- Full E2E run (270 tests, 4 browser projects): 215 passed, 51 skipped by design, 4 failed. Fixed:
  - Template test still assumed 8 templates; now checks all 12.
  - "Remove latest export" now deletes the device copy before updating the list (a quick reload could bring it back).
  - WebKit briefly reported an identical service worker as "waiting" → update toast covered the editor. The update offer now compares the waiting and active worker versions (`sw.js` answers a `version` message). The PWA update test now changes the version, like a real release.
  - Affected suites rerun: all green.
- Lighthouse (`scripts/lighthouse.mjs`, reports in `docs/lighthouse/`, local preview, simulated mobile/desktop):

  | Page | Before (perf, mobile) | After (perf, mobile) | Perf, desktop | a11y / bp / SEO |
  |---|---|---|---|---|
  | home | 81 | 85 | 100 | 100 / 100 / 100 |
  | en | 88 | 90 | 100 | 100 / 100 / 100 |
  | guide | 93 | 95 | 100 | 100 / 100 / 100 |
  | studio | 92 | 92 | 100 | 100 / 100 / SEO 63 (by design: `noindex`) |

  - Changes: preload of the two first-screen fonts per language; showcase images lazy with 640-px copies (`scripts/make-showcase-small.mjs`) and `srcset`; footer logo link name fixed; studio meta description. CLS is now 0 on every page.
  - Remaining: mobile first paint ≈2.9 s under throttled 4G (CSS + fonts); a shared 75 KB chunk is half unused on the home page.
- Screenshots reviewed: desktop and phone, ar/en, dark/light.
- Not done (no device available): physical iPhone/Android and real WhatsApp tests. Everything above is browser simulation (Chromium, Playwright WebKit on Windows).

---

# مجتمع ردّة (brief received 2026-12-20, queued after launch Phase 8)
Milestones: C1 backend + routes · C2 deliberate publish · C3 use + remix · C4 discovery · C5 ownership + moderation · C6 limits/validation/cleanup + copy · C7 two-session verification + Arabic setup guide.
Decisions (C0):
- No Docker/WSL/Postgres on this machine → no local Supabase stack. Backend is vendor-neutral: Web-standard functions (`api/`, Vercel `fetch` signature) + plain Postgres + a storage driver. Production target: Supabase Postgres + private Supabase Storage bucket (not created; needs owner approval). Local dev/tests: PGlite (real Postgres 17 in WASM) over the wire protocol + filesystem storage. Verified: roles + RLS enforced through `postgres` client → PGlite socket.
- API connects as owner but every request runs `SET LOCAL ROLE radda_api` with the verified guest/admin id in a transaction setting → RLS is the authority for ownership. Tables live in schema `radda` (not exposed to Supabase's REST API); anon/authenticated get no grants.
- Guest identity: server-issued random session (HttpOnly cookie, only its hash stored), created only on publish/like/report. Favorites stay on the device. Admin: password (scrypt hash, set by a CLI, no hardcoded or public signup) + server sessions, verified on every admin call.
- Each request runs in a transaction with `SET LOCAL ROLE radda_api`, so RLS decides ownership, not the app code.

## C1–C7 — done (2026-12-20) ✅
- **C1 infrastructure:** `server/` (api, db, storage fs|supabase, media validation, security), `server/migrations/001_community.sql` (schema `radda`, RLS on every table, column grants, guard trigger, definer functions), `api/index.js` bundle (built by `npm run build`), `vercel.json` rewrites + daily cron, `.env.example` (placeholders), CLI `npm run community:migrate|admin|cleanup`, Vite dev/preview middleware with local PGlite. Routes `/community/`, `/community/<id>/`, `/admin/community/` (+ `/en/`); nav and footer link; post/admin out of the sitemap, admin `noindex`.
- **C2 publish:** `PublishPanel` in the finished export (private by default). Public = form only; one upload on «انشر باسم مجهول» after an unchecked consent box. Progress, cancel (cancels the server upload), retry with the same client key (no duplicates), link only after server confirmation, pending state under review, recovery code shown once. Saved projects: library 🌐 opens the project and the export sheet in public mode.
- **C3 use/remix:** download (counted as a use), WhatsApp guide link, file share only where `canShare` (never claims sent). «عدّل نسخة» → `/studio/?remix=<id>` through the unsaved-draft guard → new private project (`remixOf`); editable text comes back as real layers over a clean base (offered only for simple, full-length, built-in-font text; otherwise flattened).
- **C4 discovery:** feed (search AR/EN normalised server-side, new/trending/used/favorites, 5 categories, cursor + auto-load, skeletons, empty/retry/offline), filters in the URL, scroll/list restored on back, detail sheet (Esc, focus return), permalink page, desktop QR generated locally, one audio at a time, stops offscreen/hidden. Home «من مجتمع ردّة» shows featured posts only, loads near view, hidden when none. Interactive chunks load after hydration; home JS unchanged (shared chunk 75 KB gz).
- **C5 ownership/moderation:** library tabs «منشوراتي» (unpublish/republish/delete/new recovery code/recover) and «المفضلة» (device only). `/admin/community/` login (server sessions), reports with preview, hide/restore/approve/remove/feature, related copies, pause uploads, review mode, audit log.
- **C6:** server limits (`LIMIT_*`), storage quota, file validation, cleanup job. Privacy wording updated: home, features, FAQ (+ «وش هو مجتمع ردّة؟»), privacy page (what is uploaded, cookie, IP hash, reports, residual caching), terms, studio note.
- **C7 verification:** `tests/e2e/community.spec.ts` on a real local backend (preview :4175 + PGlite in memory). Result: 5/5 desktop (sessions A, B, moderator, recovered A), plus phone layout on Pixel 7 and iPhone 13 emulation. Checked: private export/cancel = 0 API calls, choosing Public = status GET only, upload body has no hidden layer/file names, public sticker = exported bytes, poster without EXIF/XMP, Arabic variants found, one like per person, B's copy private until B posts it, A's post unchanged, parent link, B blocked from A's post and admin, hide → page/media/feed gone, restore, recovery code transfer, unpublish/delete → media 404, offline → error + local file kept → retry posts once, SW caches no `/api`. Server: 20 tests on PGlite.
- Fixed on the way: PGlite data folder not created on a first run (`server/localdb.ts`).
- Guide: `docs/COMMUNITY.md` (Arabic): Windows start, env, migrations, bucket SQL, first admin, cron, rollback, limits/costs, pre-launch checks. `docs/DEPLOY.md` updated.
- **Not verified:** hosted Supabase (role creation, bulk delete), Vercel function/cron, real phones, WhatsApp. Nothing deployed; no remote project created.
- Final run: lint ✅, types ✅, Vitest 105/105 ✅, build ✅ (21 pages). Playwright full suite: 214 passed, 51 skipped (by project scope), 12 failed → all in `site.spec.ts`, caused by intended changes (9th FAQ item, 2 community URLs in the sitemap, a "preview" word hitting a crude `/review/` regex) plus one regression I introduced (404 robots tag) → fixed; `site.spec.ts` rerun 56/56 ✅ on all 4 device projects.

## Launch (2026-12-20)
Verified on this machine:
- Clean clone of `salah-alstre/radda` (private) → `npm ci`, lint, typecheck, build: pass. `api/index.js` rebuilt byte-identical.
- Vitest: 113/113 passed.
- Playwright (release build, production headers): 227 passed, 51 skipped, 0 failed, 0 flaky.
  - chromium-desktop 108/6 skipped
  - webkit-desktop 62/19
  - chromium-phone 30/18
  - webkit-iphone 19/8
  - community-desktop 6
  - community-phone 1
  - community-iphone 1
  - Phones are emulation, not devices.
- Lighthouse (local release build), mobile/desktop performance: home 87/100, en 90/100, guide 96/100, studio 92/100, community 95/100.
  - Accessibility and best practices 100 everywhere.
  - SEO 100, except the studio at 63 (intentional `noindex`).
- Bundled function on an empty Postgres:
  - Migrations self-apply; status and feed return 200.
  - `/api/_dev/*` returns 404.
  - Reads `POSTGRES_URL`, stripping `supa=` and keeping `sslmode`.
- README media recorded by `scripts/capture-readme.mjs` (generated clip, synthetic posts on a local test backend).

### Production (2026-12-20)

- Vercel project `radda` (team error-25s-projects), Git-linked to the private repository; pushes to `main` deploy to production. Domain: https://radda.vercel.app. Functions run in `fra1`.
- Supabase (free plan) connected through the Vercel Marketplace; `CRON_SECRET` set as a sensitive variable.
- Fixed on the way:
  - `trailingSlash` redirected every `/api/...` call before the rewrite. It was replaced by an explicit page redirect that skips `/api` and files; this was checked on a preview first.
  - Storage accepts the newer `sb_secret_` keys and logs storage failures with their status.
  - The bucket now allows the `application/octet-stream` type used for uploads before they are checked, and an existing bucket is updated to the expected private settings.
- Live checks on https://radda.vercel.app, signed out:
  - Pages return 200 (ar/en, studio, guide, community, admin shell), and so do robots and the sitemap.
  - Security headers are present, and `crossOriginIsolated` is true in the studio.
  - Status returns `available:true`.
  - `/api/_dev/*` returns 404, admin APIs return 403 without a session, the cron returns 401 without its secret, and a cross-origin POST returns 403.
- Live write test:
  - Exported the built-in example and published it through the real UI (post `published`).
  - The media was served (video/mp4), the permalink returned 200, and the owner delete returned 200.
  - Afterwards the post returned 404 and the feed was back to 0 posts.
  - The cron with its secret returned 200.
- Not done: first moderator account (created by the owner, steps in docs/COMMUNITY.md), physical devices, WhatsApp.

## iPhone sound and timeline drag (branch `fix/ios-audio-timeline`, 2026-12-21)

The report came from a screen recording on an iPhone: there was no sound in the preview, and the timeline stuttered while trimming.

### Causes, with evidence

1. **No sound with the ring/silent switch on (likely, not yet confirmed on a device).**
   - In the recording, Safari's audio indicator is visible while playback runs, so the Web Audio graph was producing sound. Yet nothing was heard.
   - Web Audio on iOS uses the ambient category, which the silent switch mutes. The fix sets `navigator.audioSession.type = 'playback'` (Safari 16.4+) inside the tap that starts playback.
2. **Interruptions.**
   - A notification banner appears in the recording, and afterwards the audio indicator is gone while the video keeps playing.
   - iOS moves the context to `interrupted`. Before the fix, nothing noticed this. Now the player stops the source node, shows a tap-to-retry button (Arabic and English), and restarts the sound in place once the context runs again.
3. **Restart on every pointer move.**
   - Each move ran `configure()`, which paused and replayed while playing. This stopped and restarted both the source node and the video, and queued overlapping seeks. It produced the clock stall visible in the recording.
   - Measured on the old build: about 200 restarts per playing drag at normal CPU speed, and about 300 overlapping seeks.

### What changed

- **`src/state/player.ts`:**
  - One audio path (the video element stays muted).
  - The context is unlocked synchronously inside the tap and the playback session is declared.
  - State handling covers interrupted, blocked and closed.
  - A generation token prevents duplicate nodes from repeated taps.
  - Playback pauses when the page is hidden.
  - The clock follows the audio clock.
  - New scrub API: pause at most once, one seek in flight with only the newest target pending, a frame-accurate settle on release, and resume at most once.
  - Drift resync waits for an active seek to finish and runs at most every 0.4 s, so slow 4K decoders are not sent from seek to seek.
- **`src/components/Timeline.tsx`:**
  - Drags are coalesced with rAF.
  - One layout read per drag, with a grab offset so a handle does not jump when grabbed.
  - The overlay is painted directly during the drag.
  - Waveform columns are cached and only shifted during a drag, never rescanned.
  - One undoable trim is committed on release.
  - `pointercancel` reverts the drag, `lostpointercapture` commits the last position, and unmount aborts.
  - Linked original audio, zoom, trim constraints and RTL are preserved.
- **`src/state/editor.tsx`:** the mix key is computed in the same render, so a committed trim resumes once instead of twice. The undo key is set per drag.
- **`src/components/SoundStatus.tsx` (new):**
  - Separate states for blocked/interrupted (a retry button), unsupported, loading, failed and no-track. Intentional silence shows nothing.
  - An opt-in `?audiodebug` readout shows context state, audio session, clocks, signal levels and error names. It shows no media and no filenames.
- **`src/lib/media.ts`:** `seekVideo(..., {waitFrame:false})` for scrub previews.
- **`src/lib/timeline.ts`:** `waveformShift`.

### Measurements

- **Method:** `scripts/measure-timeline.mjs`, Chromium headless, desktop, 60 Hz pointer moves, CPU throttling via CDP. Before = main 663556c, after = this branch.
- **Synthetic 12 s clip, ×4 CPU:**
  - Restarts during a playing drag: 67–77 before → 0 after (one resume after release).
  - Overlapping seeks: up to 107 → 0.
  - Overlay p95: 89–184 ms → 15–78 ms (most cases under 33 ms).
  - Near-end release: playback was left stopped before; now it resumes once from the selection start.
  - Final trim and frame errors: 0.
- **Synthetic clip, ×1 CPU:** overlay p95 15–16 ms in every scenario, preview lag p95 about 21 ms, 0 restarts.
- **The reported 4K iPhone clip** (local only, never committed):
  - Restarts: up to 153 → 0.
  - Overlapping seeks: up to 305 → 0.
  - Paused handle drags now show preview frames; before, almost none.
  - Overlay p95 at ×1 CPU: 48–79 ms. This machine renders canvas in software (SwiftShader), so 4K decode-and-draw dominates. This is a limit of the headless environment, not a measurement of a phone.

### Tests

- `tests/e2e/preview.spec.ts` runs on the Chromium desktop and phone projects with normal gesture rules, and on WebKit. It covers:
  - Sound after a real tap.
  - Trimming while playing.
  - Interruption and retry.
  - Repeated taps.
  - Mute and replacement.
  - Frame-accurate paused drags.
  - A near-end release.
  - An exported MP4 decoded independently for tone and sync.
- Playwright WebKit on Windows has no video or Web Audio, so those cases are skipped there and listed as skipped.
- `tests/unit/player.test.ts` and new `waveformShift` cases.

### Not verified

- No physical iPhone was used. The silent-switch cause is supported by the recording and by platform behaviour, but it is not confirmed on a device. A Safari checklist is in the delivery report.

## Export dialog, background publishing, transparent stickers (branch `feat/export-publish-alpha`, 2026-12-21)

Builds on `fix/ios-audio-timeline` (its audio and timeline fixes are kept unchanged).

### Causes, with evidence

- **Empty area in «جهّز لواتساب»:** each category pill held an `sr-only` (absolutely positioned) radio inside a label that was not positioned, so the radio's containing block was the `<dialog>`. That inflated the dialog's own scroll area, and focusing «حيوانات» scrolled the dialog itself.
  - Measured at 1366×768 on main: dialog scrollTop 945 (scrollHeight 1652 vs 707), header at y = −894.
  - At 390×844: scrollTop 1207.
- **White side bars in the MP4:** an MP4 cannot carry transparency, and the matte colour defaulted to white, with no other choice offered at export.
- **Animated WebP "transparency":** the WebP encoder crops each frame to its opaque area (the margins are uncovered canvas). It also writes an opaque **white** background hint and no alpha flag, so any decoder that follows the hint paints the margins white.
- **Publishing tied to the sheet:** the request lived in `PublishPanel` and was aborted on unmount, so closing the sheet cancelled it. The poster was made only after the tap.

### What changed

- **`Modal` (`ui.tsx`, `index.css`):**
  - The dialog is a clipped flex column with a fixed header and one scrolling body (`min-h-0 flex-1`).
  - Height is limited by the visual viewport (on-screen keyboards) and the safe areas.
  - Short content keeps its natural height.
  - The body's scroll resets only when the step changes.
  - Category pills are `relative` and show a focus ring.
- **Background publishing:**
  - `lib/publishJob.ts` holds one studio-level job: a snapshot of the exact files and form values, the same client key on retry, and cancellation that reads the upload back before reporting.
  - A recovery code lost on a retry is reissued. The job is never resumed after a reload, and a warning appears before leaving the page.
  - `PublishReceipt.tsx` adds the receipt (thumbnail, Prepare / Upload / Check stages, measured or indeterminate progress, download and share, keep editing, new sticker with draft protection, retry, cancel).
  - It also adds the studio status card, which can be minimised and opens the details sheet.
  - `makePoster` is bounded by timeouts and abort, cached per file and prepared when «عام» is chosen. Hashes are cached per file as well.
- **Transparent stickers:**
  - When the composition has see-through areas, the sheet offers «ملصق شفاف»: a WebP with real alpha (animated if it moves) and the sound as a separate, labelled M4A.
  - `AlphaPlayer` drives the picture from the sound's clock.
  - `markAnimatedAlpha` sets the alpha flag and makes the background hint transparent.
  - The MP4 fill is chosen in the sheet: colour, blur, or crop to fill. A live preview of the exact opaque frame and a visible crop outline are shown, and the choice can be undone. It is stored in `edit.matteMode`, so cached results are invalidated.
- **Community:**
  - New media kinds `alpha` and `sound` (representation version 2).
  - Server validation walks every WebP chunk and requires real transparency. It also checks 512×512, ≤ 500 KB, ≤ 10.5 s, ≤ 630 frames and no metadata. The M4A must hold exactly one AAC track.
  - Transparent posts are supported in the feed, the detail page, downloads (WebP + M4A), remix (the transparent picture with its sound as the main sound) and the moderator previews.
  - Old MP4 posts are unchanged.

- **Preview deployments are read-only for the community** (`server/vercel.ts`, `server/storage.ts`): they share production's database and storage, so they refuse every write (posts, likes, reports, moderation, cleanup), skip migrations and never change the bucket. The publish form says so. `RADDA_PREVIEW_WRITES=1` lifts this for a preview with its own backend.

### Tests

- `tests/e2e/transparent.spec.ts` decodes the downloaded files of a portrait clip that contains white (`scripts/make-transparency-fixtures.mjs`):
  - Alpha 0 in the margins and opaque white inside, in every frame.
  - Composites over dark and bright backgrounds.
  - The 440 Hz sound file.
  - Picture and sound in sync in the preview.
  - The exact MP4 colour, blur and crop fills, plus undo and cache invalidation.
  - No offer for an opaque project.
- `tests/e2e/publish.community.spec.ts` uses a 10 s delayed finalize. It covers:
  - Feedback within 200 ms.
  - Editing during the upload.
  - Exactly one post after close, reopen and reload.
  - Failure then retry.
  - Cancel while uploading.
  - Cancel while finalising (the real outcome is reported).
  - Pending review.
  - Transparent posts end to end, including the server refusing fake transparency.
  - A phone layout case.
- `tests/e2e/dialog.community.spec.ts` runs at 1366×768, 1920×1080, 1440×1600, 390×844 and 360×740, in both RTL and LTR, with keyboard and 125% zoom. It also covers the other Modal dialogs and the phone layout.
- `tests/unit/transparency.test.ts` covers the alpha patch, the server WebP validation and the fill logic.

### Not verified

- No physical phone was used, and WhatsApp itself was not tested.
- Playwright WebKit on Windows has no video decoding, so the iPhone emulation skips the cases that need an export first.

