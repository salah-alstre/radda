# Optional native companion (not built, not required)

Radda is and stays a website. It prepares files; WhatsApp itself turns them into stickers. This note
records what a separate native app *could* add one day, so the limits of the website are explicit.
Nothing in the site depends on it, links to it, or pretends it exists.

Sources (re-checked 2026-12-20): `github.com/WhatsApp/stickers` README, `Android/README.md`,
`iOS/README.md`, wiki "Sticker Sounds".

## Why the website cannot add stickers
- WhatsApp documents **no web mechanism** (no URL, web intent, `wa.me` link or Web Share target) for
  adding a sticker or a pack. The only documented ways are native:
  - Android: an `Intent` with action `com.whatsapp.intent.action.ENABLE_STICKER_PACK`, extras
    `sticker_pack_id`, `sticker_pack_authority`, `sticker_pack_name`, started with
    `startActivityForResult`; the app must export a `ContentProvider` (read permission
    `com.whatsapp.sticker.READ`) serving `metadata`, `stickers` and `stickers_asset`.
  - iOS: the pack JSON (WebP/PNG stickers, PNG tray, optional `sound_data`) is put on the
    pasteboard and `whatsapp://stickerPack` is opened.
- Therefore Radda has **no "Add to WhatsApp" button** and no "Open WhatsApp" button: neither can be
  backed by a documented web mechanism, and the brief forbids fake ones.

## What the website does instead (implemented)
- Primary output: a square H.264/AAC MP4 for WhatsApp's own *Create sticker* flow (pick the clip →
  *Original sound*). That in-app flow is not described in the official docs above; Radda's guide
  describes it as user steps only and never reports success.
- Web Share API with real `File`s, only from a tap, `canShare()` first, cancel/failure handled,
  download always available; the UI states that sharing sends an ordinary video, not a sticker.
- The latest export is kept on the device (IndexedDB) so it is waiting when the user returns.
- Advanced "pack files": 512×512 WebP + 96×96 tray + Opus sound within the documented limits
  (static ≤100 KB, animated ≤500 KB, frames ≥8 ms, ≤10 s; sound Opus/M4A ≤256 KB, ≤10 s) for use
  with a pack app.

## What a companion app would add
- Real pack installation via the intents above, 3–30 stickers per pack, tray icon, emoji, and
  sticker sounds (WhatsApp Android 2.26.48.10+, iOS 2.26.48.23+; an invalid sound rejects the pack).
- Input: the user would open Radda's exported pack files in the app (share sheet / file picker).
  No account, no upload, no WhatsApp session access, no QR login, no private APIs.
- Cost/effort: two store listings (Google Play, App Store developer fees), review, maintenance.
  Not started; it needs the owner's decision and is outside this website-only project.
