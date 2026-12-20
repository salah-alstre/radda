<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme/banner.png">
    <img src="docs/assets/readme/banner.gif" alt="Radda (ردّة): WhatsApp stickers with your sound, made in the browser" width="100%">
  </picture>
</p>

<h3 align="center">Turn a clip, a photo, and your voice into a reaction worth sharing.</h3>

<p align="center">
  <a href="https://radda.vercel.app/en/"><b>Live site</b></a> ·
  <a href="https://radda.vercel.app/studio/"><b>Open Studio</b></a> ·
  <a href="https://radda.vercel.app/en/community/"><b>Explore Community</b></a> ·
  <a href="https://radda.vercel.app/">العربية</a>
</p>

Radda (ردّة, "a comeback") is a free, Arabic-first web studio for **WhatsApp stickers with sound**. Pick a moment from a video, GIF or photo, add a caption, record your voice or choose an effect, and Radda prepares one file that WhatsApp's own sticker maker accepts. Editing and exporting run entirely in your browser: no account, no watermark, no upload. Sharing to the optional **Radda Community** is a separate, deliberate step.

<p align="center">
  <img src="docs/assets/readme/studio-walkthrough.gif" alt="Importing a clip, typing an Arabic caption and dragging it into place, choosing a sound effect, and previewing the sticker in the Radda studio" width="100%">
</p>

**Hear an example:** open the [live playground](https://radda.vercel.app/en/#playground) and tap any sticker, or open the [built-in example in the studio](https://radda.vercel.app/studio/?example=1) and press play. The file the studio exported from that example is in this repository: [`demo-sticker.mp4`](docs/assets/readme/demo-sticker.mp4) (512 × 512 H.264 with AAC sound, 3 s, metadata removed).

## How it works

1. **Import** a video, GIF, photo or sticker. Nothing leaves the device.
2. **Edit**: trim, crop, fit or fill, background removal for stills, effects, and text and shape layers you can drag, resize and rotate on the stage.
3. **Sound**: keep the clip's own audio, import an audio file, take the sound from another video, record your voice (optionally with a voice effect), or add built-in sound effects as layers on a timeline.
4. **Prepare for WhatsApp**: the export sheet builds the right file for your project and checks it before offering it.
5. **Send** from WhatsApp itself: *Stickers → Create*, choose the exported file, then turn on its sound in WhatsApp's editor. The [guide](https://radda.vercel.app/en/guide/) walks through it for iPhone and Android.

## Features

- **Studio**: text, shape and emoji layers, image or color backgrounds, Arabic and Latin fonts (including your own font files), text styles, snapping guides, undo and redo, zoom, a multi-track timeline, templates, and a library of saved projects with search, favorites and backup or restore.
- **Sound**: original audio extraction across common containers and codecs, local fallback decoding with FFmpeg.wasm, microphone recording with voice effects, effect layers, mute and solo, and a waveform timeline.
- **Exports**:
  - MP4: a square H.264 and AAC clip with fast start, sized for WhatsApp's sticker maker.
  - PNG + M4A: a transparent still with a matching sound file.
  - Animated or static WebP and Opus audio, checked against WhatsApp's sticker-pack limits, for developers building native packs.
  - Exports can be cancelled and repeated. A photo or GIF project that only produced a PNG is offered a one-tap MP4 version before posting.
- **Public site**: Arabic (RTL) at `/` and English at `/en/`. Home, templates, guide, FAQ, privacy, terms and about pages are pre-rendered at build time. Light and dark themes, an installable PWA, and offline use of the studio after its first visit.
- **Radda Community** (optional):
  - Opt-in anonymous posting, shown as "مجهول" or "Anonymous".
  - Search that tolerates Arabic spelling variants, categories, likes, and per-sticker pages with a QR code.
  - **Edit a copy**: opens a post as a new private project. Plain captions come back as editable text; anything that could hide something underneath stays flattened into the picture.
  - Recovery codes, report handling, and a moderation dashboard.

## Gallery

| Home (English) | Studio |
|---|---|
| <img src="docs/assets/readme/home.png" alt="Radda home page in English" width="100%"> | <img src="docs/assets/readme/studio.png" alt="The Radda studio with a clip, an Arabic caption and a sound effect" width="100%"> |
| **Community** | **Home (Arabic, RTL)** |
| <img src="docs/assets/readme/community.png" alt="Radda Community feed with synthetic test posts" width="100%"> | <img src="docs/assets/readme/home-ar.png" alt="Radda home page in Arabic, right to left" width="100%"> |

<p align="center">
  <img src="docs/assets/readme/mobile-editor.png" alt="The studio on a phone-sized screen with an Arabic caption" width="300">
</p>

### Remix from the Community

<p align="center">
  <img src="docs/assets/readme/community-remix.gif" alt="Playing a community sticker, choosing Edit a copy, changing the caption and the sound in a private copy" width="100%">
</p>

The posts in these captures are synthetic test posts on a local test backend; the yellow banner in the feed says so. Nothing in this repository shows real users or real engagement.

## Privacy, sharing and WhatsApp

- **Local editing.** Media is decoded, edited and encoded in the browser using WebCodecs, FFmpeg.wasm and ONNX Runtime Web. Projects are stored in the browser's IndexedDB. The site makes no third-party requests: no CDN, no analytics, no tracking.
- **Opt-in sharing.** Opening the publish panel, choosing *Public*, saving, exporting, sharing and cancelling never upload anything. A post is created only when you press **Publish** after confirming you have the rights to the content. Publishing is never queued in the background, including by the service worker.
- **What "anonymous" means.** Posts show no name. The server stores a random guest cookie (`radda_guest`, HttpOnly), keeps only hashes of guest IDs and recovery codes, and uses salted, daily-rotated hashes of client addresses for rate limits. It is not a guarantee against everything: whatever is visible or audible in a sticker is public, people can download a public sticker, and the hosting providers process requests as any web host does.
- **WhatsApp.** Radda has no "Add to WhatsApp" button because browsers have no official way to add stickers to WhatsApp. You choose the exported file inside WhatsApp's own sticker maker. A share sheet closing is not treated as proof that anything was sent or added. Sticker sounds depend on your WhatsApp version and account; see [docs/WHATSAPP_NOTES.md](docs/WHATSAPP_NOTES.md).

## Quick start (Windows PowerShell)

Requires Node.js 22.18 or newer.

```powershell
git clone https://github.com/salah-alstre/radda.git
cd radda
npm install
npm run dev
```

Open http://localhost:5173. `npm install` copies the FFmpeg.wasm and ONNX Runtime files into `public/` (they are not committed).

To try the production build:

```powershell
npm run build
npm run preview
```

### Studio only, or with the Community backend

- **Studio only (default).** With no database configured, the site and studio work fully, and the Community shows "unavailable".
- **Local Community.** Copy `.env.example` to `.env.local`. With `RADDA_LOCAL_DB` set, `npm run dev` and `npm run preview` start a real Postgres (PGlite) inside the Vite server and store media on disk under `.local/`. No accounts are needed. Create a local moderator with `npm run community:admin -- <username>` while the dev server is stopped; the password is typed without echo.

## Stack

- **App:** React 19, TypeScript (strict), Vite 8 (multi-page, pre-rendered), Tailwind CSS 4, lucide-react, idb.
- **Media:** WebCodecs via [mediabunny](https://github.com/Vanilagy/mediabunny), [FFmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm) (single- and multi-threaded cores), [ONNX Runtime Web](https://onnxruntime.ai/) with the U²-Net (u2netp) model for background removal, gifuct-js.
- **Community API:** a single web-standard `fetch` handler ([server/api.ts](server/api.ts)) bundled into one Vercel function ([api/index.js](api/index.js)). Postgres via [postgres](https://github.com/porsager/postgres) with row-level security, private object storage (Supabase Storage, or local files in development).
- **Tests:** Vitest, Playwright (Chromium and WebKit), ffprobe and ffmpeg checks on exported files, Lighthouse.

## Configuration

All variables are server-side. None are exposed to the browser bundle. See [.env.example](.env.example) for the full list with comments.

| Variable | Example (safe placeholder) | Purpose |
|---|---|---|
| `DATABASE_URL` *or* `POSTGRES_URL` | `postgresql://postgres.<ref>:<password>@<pooler-host>:6543/postgres` | Postgres connection (transaction pooler). `POSTGRES_URL` is what the Supabase integration on Vercel adds. |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` | Storage API base URL |
| `SUPABASE_SERVICE_ROLE_KEY` *or* `SUPABASE_SECRET_KEY` | `<service-role-key>` | Server-only key for the private bucket (legacy JWT or `sb_secret_` key). Never prefix it with `VITE_`. |
| `STORAGE_BUCKET` | `community` | Private bucket name, created automatically on first upload if missing |
| `STORAGE_DRIVER` | `supabase` or `fs` | Defaults to `supabase` when the two Supabase variables exist, otherwise `fs` (local only) |
| `CRON_SECRET` | `<random string>` | Authorizes the daily `/api/cron/cleanup` job |
| `RATE_SALT` | `<random string>` | Salt for rate-limit hashes (derived from the service key if unset) |
| `RADDA_AUTO_MIGRATE` | `1` | Apply pending migrations on first request (set `0` to migrate only from the CLI) |
| `LIMIT_*` | see `.env.example` | Posting, storage and abuse limits |
| `RADDA_LOCAL_DB` | `.local/pglite` or `memory` | Local development database (ignored on Vercel) |

### Database and storage

- The schema lives in [server/migrations](server/migrations). Migrations are forward-only, recorded in `radda.migrations`, and applied under an advisory lock by the function on first use or with `npm run community:migrate`.
- Tables live in a `radda` schema that Supabase's public REST API does not expose. Each request runs as a restricted `radda_api` role with row-level security deciding what it may read or change.
- Uploads land in `incoming/`, are checked server-side (container, codec, duration, dimensions, frame count, size, metadata) and only then move to `posts/`.
- The first moderator is created from a terminal against the production database: `npm run community:admin -- <username> --env <file>`, where the file is a local, git-ignored file holding the production `POSTGRES_URL` (copy it from Vercel → *Storage* → the Supabase database → *.env.local*; `vercel env pull` leaves sensitive integration values empty). Delete the file afterwards. The password is entered without echo and only its scrypt hash is stored. There is no public admin registration.

The operator guide, in Arabic, covers limits, costs, moderation and retention: [docs/COMMUNITY.md](docs/COMMUNITY.md).

## Tests

```powershell
npm run lint
npm run typecheck
npm test
npm run fixtures
npx playwright install chromium webkit
npm run e2e
```

- `npm test` runs the unit tests and the Community API tests against a real Postgres (PGlite): row-level security, ownership, moderation, rate limits, uploads and cleanup.
- `npm run e2e` runs against the production build with production headers:
  - Desktop and phone emulation in Chromium and WebKit.
  - Two independent browser sessions against a local Community backend.
  - Every exported file is decoded with ffprobe and ffmpeg to check dimensions, codecs, duration, fast start, sound and timing.
  - A check that the studio makes no external requests.
- Phone projects are browser emulation on a desktop, not real devices.

## Deployment

The site is a static build (`dist/`) plus one function (`api/index.js`). [vercel.json](vercel.json) holds the build settings, rewrites, security headers (CSP, COOP/COEP for multi-threaded FFmpeg), cache rules and the daily cleanup cron.

1. Import the repository into Vercel. The settings come from `vercel.json`.
2. For the Community, add Supabase from the Vercel Marketplace (or set the variables above), plus `CRON_SECRET`.
3. Deploy, then create the first moderator as described above. The dashboard is at `/admin/community/`.

Pushes to `main` deploy to production automatically; other branches get protected preview deployments that share the production database, so use them for read checks only.

**Rollback.** In Vercel, open *Deployments*, pick the previous production deployment and choose *Instant Rollback*. Database migrations are forward-only and older deployments run against the newer schema, so roll back the code only. To take only the Community offline, pause posting from the moderation dashboard, or remove the database variable and redeploy: the site and studio keep working, and the Community shows "unavailable". More detail is in [docs/DEPLOY.md](docs/DEPLOY.md).

## Limitations

- Nothing has been tested inside the WhatsApp app or on physical phones by this project. iPhone and Android coverage is browser emulation.
- Sticker sounds in WhatsApp depend on the app version and rollout; older versions add the sticker without sound.
- HEIC photos open only in browsers that decode HEIC. Radda suggests a workaround instead of converting.
- Animated GIF and WebP decoding is capped at 10 seconds and 300 frames (120 in low-memory mode).
- Multi-threaded encoding needs cross-origin isolation headers; without them Radda falls back to a slower single-threaded encoder.
- The Community runs on free tiers with fixed limits, and a free Supabase project pauses after a week without activity. Removed posts can stay in a CDN or browser cache for up to five minutes, and copies people downloaded cannot be recalled.

## Credits

- U²-Net by Xuebin Qin et al. (Apache-2.0), ONNX export from [rembg](https://github.com/danielgatis/rembg) (MIT). Details in [public/models/README.md](public/models/README.md).
- FFmpeg.wasm, mediabunny, ONNX Runtime Web, and fonts from [Fontsource](https://fontsource.org/) (Tajawal, Cairo, Changa, Lalezar, Reem Kufi, Amiri, Alexandria, Readex Pro, Anton, Bangers, Permanent Marker), each under its own license.
- Radda is independent and not affiliated with WhatsApp or Meta.

The Arabic version of the original project notes is in [docs/README.ar.md](docs/README.ar.md).
