# What was verified about WhatsApp (2026-12-18)

Sources read on 2026-12-18:
- https://github.com/WhatsApp/stickers/wiki/Sticker-Sounds (last edited 2026-12-11)
- https://github.com/WhatsApp/stickers/blob/main/Android/README.md#sticker-sounds
- https://github.com/WhatsApp/stickers/blob/main/iOS/README.md#sticker-sounds
- https://github.com/WhatsApp/stickers

Findings
- Sticker sounds: one optional sound per sticker, played when the recipient taps it.
  Third-party (native) sticker apps can add sounds from 2026-12-10. Supported on
  WhatsApp Android 2.26.48.10+ and iOS 2.26.48.23+; older versions add the pack without sounds.
- Native pack sound format: Ogg Opus with `.opus` (recommended) or AAC in MP4 with `.m4a`.
  ≤ 256 KB (≤ 100 KB recommended), ≤ 10 s, mono recommended, no gaps in Ogg granule
  positions (`aresample=48000:async=1:first_pts=0`), `.m4a` without edit list (`-use_editlist 0`).
  One invalid sound makes WhatsApp reject the whole pack. iOS < 2.26.49 may not play m4a on tap.
- Native pack images: 512×512 WebP, static ≤ 100 KB, animated ≤ 500 KB, frame ≥ 8 ms,
  animation ≤ 10 s, first frame should be the complete image, 3–30 stickers per pack,
  tray icon 96×96 ≤ 50 KB.
- Installation of packs requires a **native app**: Android `ENABLE_STICKER_PACK` intent with a
  ContentProvider; iOS pasteboard JSON + `whatsapp://stickerPack`. There is **no official web or
  browser mechanism** to add a sticker or pack.
- The four pages do **not** describe WhatsApp's in-app sticker maker (Create, sound control,
  "Original sound", audio import). Radda's phone guide for that flow is written from the product
  brief and must be confirmed on a real device (see README checklist).

Decisions for Radda
- No "Add to WhatsApp" button: no verified browser mechanism exists. Radda only prepares files
  and explains the in-app steps. A share sheet result is never reported as "sent" or "added".
- Primary output: square H.264/yuv420p + AAC MP4 with fast start, to pick in WhatsApp's
  Create flow. Still workflow: transparent PNG + matching M4A (no edit list) + combined MP4.
- Advanced export (developers): 512×512 WebP and mono Ogg Opus `.opus` checked against the
  limits above, labelled as native sticker-pack assets.
