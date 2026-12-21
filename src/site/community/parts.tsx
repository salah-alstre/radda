// Building blocks of the community pages: sticker card with tap-to-play (one sound at a time),
// detail sheet, "use" actions, report form and the locally generated QR code.
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { Copy, Download, ExternalLink, Flag, Heart, Pause, Play, Share2, ThumbsUp, Volume2, VolumeX, Wand2, X, Repeat2, Type } from 'lucide-react';
import type { PublicPost, ReportReason } from '../../lib/communityTypes';
import { REPORT_REASONS } from '../../lib/communityTypes';
import { COMMUNITY_COPY, fmt, type CommunityCopy } from '../../lib/communityCopy';
import { CommunityError, fetchMedia, isFavorite, permalink, recordUse, report, setLike, subscribeLists, toggleFavorite } from '../../lib/community';
import { downloadFile } from '../../lib/share';
import { AlphaPlayer } from '../../components/AlphaPlayer';
import { pathFor, postPath, STUDIO, type Lang } from '../routes';
import { cx } from '../Chrome';

export const copyFor = (lang: Lang): CommunityCopy => COMMUNITY_COPY[lang];
export const errText = (k: CommunityCopy, e: unknown) => k.errors[e instanceof CommunityError ? e.code : 'unknown'];

// ───────────── one sound at a time ─────────────
let playing: { id: string; stop: () => void } | null = null;
const playListeners = new Set<() => void>();
const emitPlay = () => playListeners.forEach((f) => f());
export function stopAll() {
  playing?.stop();
  playing = null;
  emitPlay();
}
const usePlayingId = () =>
  useSyncExternalStore(
    (f) => {
      playListeners.add(f);
      return () => playListeners.delete(f);
    },
    () => playing?.id ?? null,
    () => null,
  );

/** Square sticker preview: poster image, and the video (with its sound) only after a tap. */
export function StickerPlayer({ post, k, size = 'card', instanceId }: { post: PublicPost; k: CommunityCopy; size?: 'card' | 'large'; instanceId?: string }) {
  const autoId = useId();
  const id = instanceId ?? autoId;
  const current = usePlayingId();
  const on = current === id;
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const alpha = post.media.alpha;

  const toggle = () => {
    if (on) return stopAll();
    stopAll();
    // A transparent sticker's player stops when it unmounts (its picture follows its sound).
    playing = { id, stop: () => video.current?.pause() };
    emitPlay();
  };
  // Stop when the card scrolls away or the page is hidden.
  useEffect(() => {
    if (!on || !box.current) return;
    const io = new IntersectionObserver(([e]) => !e.isIntersecting && stopAll(), { threshold: 0.2 });
    io.observe(box.current);
    const vis = () => document.hidden && stopAll();
    document.addEventListener('visibilitychange', vis);
    return () => {
      io.disconnect();
      document.removeEventListener('visibilitychange', vis);
    };
  }, [on]);
  useEffect(() => () => void (playing?.id === id && stopAll()), [id]);

  return (
    <div ref={box} className={cx('relative aspect-square overflow-hidden rounded-2xl', alpha ? 'checker' : 'bg-[#0d1210]', size === 'large' && 'rounded-3xl')} data-transparent={alpha ? '1' : undefined}>
      <img src={post.media.poster} alt="" width={256} height={256} loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
      {on && alpha && <AlphaPlayer visual={alpha} sound={post.media.sound ?? null} playing onEnded={() => stopAll()} className="absolute inset-0 checker" testid="sticker-alpha" />}
      {on && !alpha && (
        <video
          ref={video}
          src={post.media.sticker}
          autoPlay
          playsInline
          preload="auto"
          onEnded={() => stopAll()}
          className="absolute inset-0 h-full w-full object-cover"
          data-testid="sticker-video"
        />
      )}
      <button
        type="button"
        onClick={toggle}
        aria-pressed={on}
        aria-label={on ? k.pause : k.playSticker.replace('{title}', post.title)}
        className="absolute inset-0 grid place-items-end p-2.5 text-start focus-visible:outline-offset-[-4px]"
        data-testid="play-sticker"
      >
        <span className={cx('grid h-11 w-11 place-items-center rounded-full shadow-lg transition-transform', on ? 'bg-emerald text-on-emerald' : 'bg-black/60 text-white backdrop-blur')}>
          {on ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" className="translate-x-px" />}
        </span>
      </button>
      <span className="pointer-events-none absolute start-2.5 top-2.5 flex items-center gap-1 rounded-full bg-black/60 px-2 py-1 text-[11px] font-semibold text-white backdrop-blur" data-testid="sound-badge">
        {post.hasSound ? <Volume2 size={12} aria-hidden="true" /> : <VolumeX size={12} aria-hidden="true" />}
        <span className="sr-only">{post.hasSound ? k.withSound : k.noSound} · </span>
        <span className="tabular">{fmt(k.seconds, (post.durationMs / 1000).toFixed(1))}</span>
      </span>
    </div>
  );
}

// ───────────── favorites and likes ─────────────
export function useFavorite(id: string) {
  return useSyncExternalStore(
    subscribeLists,
    () => isFavorite(id),
    () => false,
  );
}

export function FavoriteButton({ id, k, className }: { id: string; k: CommunityCopy; className?: string }) {
  const fav = useFavorite(id);
  return (
    <button type="button" onClick={() => toggleFavorite(id)} aria-pressed={fav} aria-label={fav ? k.unfavorite : k.favorite} title={fav ? k.unfavorite : k.favorite} className={cx('grid h-11 w-11 place-items-center rounded-full transition-colors hover:bg-ink/10', fav ? 'text-[#ff5c7a]' : 'text-ink-2', className)} data-testid="favorite">
      <Heart size={19} fill={fav ? 'currentColor' : 'none'} aria-hidden="true" />
    </button>
  );
}

export function LikeButton({ post, k, liked: initial = false, onError }: { post: PublicPost; k: CommunityCopy; liked?: boolean; onError?: (m: string) => void }) {
  const [liked, setLiked] = useState(initial);
  const [count, setCount] = useState(post.likes);
  const [busy, setBusy] = useState(false);
  useEffect(() => setLiked(initial), [initial]);
  const click = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await setLike(post.publicId, !liked);
      setLiked(r.liked);
      setCount(r.likes);
    } catch (e) {
      onError?.(errText(k, e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" onClick={click} disabled={busy} aria-pressed={liked} aria-label={`${k.like} (${fmt(k.likes, count)})`} className={cx('flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-full px-3 text-sm transition-colors hover:bg-ink/10', liked ? 'text-emerald' : 'text-ink-2')} data-testid="like">
      <ThumbsUp size={17} fill={liked ? 'currentColor' : 'none'} aria-hidden="true" />
      <span className="tabular" data-testid="like-count">{count}</span>
    </button>
  );
}

// ───────────── card ─────────────
export function StickerCard({ post, k, onOpen }: { post: PublicPost; k: CommunityCopy; onOpen: (p: PublicPost) => void }) {
  return (
    <li className="flex flex-col gap-2 rounded-3xl border border-line bg-surface/60 p-2" data-testid="community-card" data-id={post.publicId}>
      <StickerPlayer post={post} k={k} />
      <div className="flex items-start gap-1 px-1">
        <button type="button" onClick={() => onOpen(post)} className="min-h-11 min-w-0 flex-1 text-start" data-testid="open-detail">
          <span className="line-clamp-1 font-semibold">{post.title}</span>
          <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-mute">
            <span data-testid="author">{k.anonymous}</span>
            {post.parent && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-0.5">
                  <Repeat2 size={12} aria-hidden="true" /> {k.remixedFrom}
                </span>
              </>
            )}
          </span>
        </button>
        <FavoriteButton id={post.publicId} k={k} className="-me-1" />
      </div>
    </li>
  );
}

export function CardSkeleton() {
  return (
    <li className="flex flex-col gap-2 rounded-3xl border border-line bg-surface/40 p-2" aria-hidden="true" data-testid="card-skeleton">
      <div className="aspect-square animate-pulse rounded-2xl bg-ink/10 motion-reduce:animate-none" />
      <div className="mx-1 h-4 w-2/3 animate-pulse rounded bg-ink/10 motion-reduce:animate-none" />
      <div className="mx-1 mb-2 h-3 w-1/3 animate-pulse rounded bg-ink/10 motion-reduce:animate-none" />
    </li>
  );
}

// ───────────── actions ─────────────
async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function CopyLinkButton({ id, k, lang }: { id: string; k: CommunityCopy; lang: Lang }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        if (await copyText(permalink(id, lang))) {
          setDone(true);
          setTimeout(() => setDone(false), 2000);
        }
      }}
      className="flex min-h-11 items-center gap-2 rounded-full border border-line px-4 text-sm hover:border-emerald/50"
      data-testid="copy-link"
    >
      <Copy size={16} aria-hidden="true" /> <span aria-live="polite">{done ? k.copied : k.copyLink}</span>
    </button>
  );
}

/** "Use this sticker": the finished file, the WhatsApp guide, and a separate share action. */
export function UseActions({ post, k, lang }: { post: PublicPost; k: CommunityCopy; lang: Lang }) {
  const [busy, setBusy] = useState<'download' | 'share' | null>(null);
  const [msg, setMsg] = useState('');
  const files = useRef<File[] | null>(null);
  const alpha = post.media.alpha;
  // A transparent post is two files: the WebP picture (no sound) and its M4A sound.
  const getFiles = async () => {
    if (!files.current) {
      if (alpha) {
        const out = [new File([await fetchMedia(alpha)], `radda-${post.publicId}-sticker.webp`, { type: 'image/webp' })];
        if (post.media.sound) out.push(new File([await fetchMedia(post.media.sound)], `radda-${post.publicId}-sound.m4a`, { type: 'audio/mp4' }));
        files.current = out;
      } else files.current = [new File([await fetchMedia(post.media.sticker)], `radda-${post.publicId}.mp4`, { type: 'video/mp4' })];
    }
    return files.current;
  };
  const download = async () => {
    setBusy('download');
    setMsg('');
    try {
      const fs = await getFiles();
      for (const [i, f] of fs.entries()) setTimeout(() => downloadFile(f), i * 400); // browsers drop back-to-back downloads
      setMsg(k.downloaded);
      void recordUse(post.publicId, 'download');
    } catch (e) {
      setMsg(errText(k, e));
    } finally {
      setBusy(null);
    }
  };
  const canShareFiles = typeof navigator !== 'undefined' && 'canShare' in navigator;
  const share = async () => {
    setBusy('share');
    setMsg('');
    try {
      const fs = await getFiles();
      if (!navigator.canShare?.({ files: fs })) {
        setMsg(k.shareFailed);
        return;
      }
      await navigator.share({ files: fs });
      // The share sheet closed; that is all a web page can know.
      setMsg(k.shareOpened);
    } catch (e) {
      setMsg((e as Error).name === 'AbortError' ? k.shareCancelled : e instanceof CommunityError ? errText(k, e) : k.shareFailed);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="flex flex-col gap-2" data-testid="use-actions">
      <button type="button" onClick={download} disabled={!!busy} className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-emerald px-5 font-semibold text-on-emerald disabled:opacity-60" data-testid="use-download">
        <Download size={18} aria-hidden="true" /> {busy === 'download' ? k.downloading : alpha ? (post.media.sound ? k.downloadTransparent : k.downloadTransparentSilent) : k.download}
      </button>
      <div className="grid grid-cols-2 gap-2">
        <a href={`${pathFor('guide', lang)}#whatsapp`} className="flex min-h-11 items-center justify-center gap-2 rounded-full border border-line px-3 text-sm hover:border-emerald/50" data-testid="use-guide">
          {k.prepareWhatsapp}
        </a>
        {canShareFiles && (
          <button type="button" onClick={share} disabled={!!busy} className="flex min-h-11 items-center justify-center gap-2 rounded-full border border-line px-3 text-sm hover:border-emerald/50 disabled:opacity-60" data-testid="use-share">
            <Share2 size={16} aria-hidden="true" /> {k.shareFile}
          </button>
        )}
      </div>
      <p className="text-xs text-mute" data-testid="use-contents">
        {alpha ? (post.media.sound ? k.transparentFiles : k.transparentFileSilent) : k.shareIsVideo}
      </p>
      <p className="min-h-5 text-sm text-ink-2" role="status" data-testid="use-status">
        {msg}
      </p>
    </div>
  );
}

export function RemixLink({ post, k }: { post: PublicPost; k: CommunityCopy }) {
  return (
    <a href={`${STUDIO}?remix=${post.publicId}`} className="flex min-h-12 items-center justify-center gap-2 rounded-full border-2 border-emerald/60 px-5 font-semibold text-ink hover:bg-emerald/10" data-testid="remix">
      <Wand2 size={18} aria-hidden="true" /> {k.remix}
      {post.captions && (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald/15 px-2 py-0.5 text-xs text-emerald">
          <Type size={12} aria-hidden="true" /> {k.editableText}
        </span>
      )}
    </a>
  );
}

export function ReportForm({ post, k, onDone }: { post: PublicPost | { publicId: string }; k: CommunityCopy; onDone?: () => void }) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [error, setError] = useState('');
  const name = useId();
  if (state === 'sent')
    return (
      <p className="rounded-2xl bg-emerald/10 p-3 text-sm" role="status" data-testid="report-sent">
        {k.reportSent}
      </p>
    );
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!reason) return;
        setState('busy');
        setError('');
        try {
          await report(post.publicId, reason, details);
          setState('sent');
          onDone?.();
        } catch (er) {
          setError(errText(k, er));
          setState('idle');
        }
      }}
      data-testid="report-form"
    >
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 font-semibold">{k.reportTitle}</legend>
        <p className="mb-2 text-xs text-mute">{k.reportLead}</p>
        {REPORT_REASONS.map((r) => (
          <label key={r} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-2 hover:bg-ink/5">
            <input type="radio" name={name} value={r} checked={reason === r} onChange={() => setReason(r)} className="h-4 w-4 accent-[var(--color-emerald)]" data-testid={`reason-${r}`} />
            <span className="text-sm">{k.reasons[r]}</span>
          </label>
        ))}
      </fieldset>
      <label className="flex flex-col gap-1 text-sm">
        {k.reportDetails}
        <textarea value={details} onChange={(e) => setDetails(e.target.value.slice(0, 1000))} rows={3} className="rounded-xl border border-line bg-bg p-2" data-testid="report-details" />
      </label>
      {error && (
        <p className="text-sm text-[#ff7a7a]" role="alert">
          {error}
        </p>
      )}
      <button type="submit" disabled={!reason || state === 'busy'} className="flex min-h-11 items-center justify-center gap-2 rounded-full bg-ink px-5 font-semibold text-bg disabled:opacity-50" data-testid="report-send">
        <Flag size={16} aria-hidden="true" /> {k.reportSend}
      </button>
    </form>
  );
}

/** QR code of the permalink, drawn on this device (qrcode is loaded only when shown). */
export function PermalinkQr({ id, k, lang }: { id: string; k: CommunityCopy; lang: Lang }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void import('qrcode').then((q) =>
      q.toDataURL(permalink(id, lang), { margin: 1, width: 360, errorCorrectionLevel: 'M', color: { dark: '#0b0f0d', light: '#ffffff' } }).then((u) => live && setSrc(u)),
    );
    return () => {
      live = false;
    };
  }, [id, lang]);
  return (
    <figure className="flex flex-col items-center gap-2 rounded-3xl border border-line bg-surface/60 p-4 text-center" data-testid="qr">
      <figcaption className="font-semibold">{k.qrTitle}</figcaption>
      {src ? <img src={src} alt={k.qrTitle} width={180} height={180} className="rounded-xl" data-testid="qr-image" /> : <div className="h-[180px] w-[180px] animate-pulse rounded-xl bg-ink/10" />}
      <p className="max-w-[16rem] text-xs text-mute">{k.qrNote}</p>
    </figure>
  );
}

// ───────────── detail sheet ─────────────
export function DetailSheet({ post, k, lang, onClose }: { post: PublicPost; k: CommunityCopy; lang: Lang; onClose: () => void }) {
  const [reporting, setReporting] = useState(false);
  const [note, setNote] = useState('');
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const close = useCallback(() => {
    stopAll();
    onClose();
  }, [onClose]);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('keydown', key);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', key);
      document.body.style.overflow = overflow;
      prev?.focus();
    };
  }, [close]);
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-6" onClick={(e) => e.target === e.currentTarget && close()} data-testid="detail-sheet">
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-y-auto rounded-t-3xl border border-line bg-panel p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl">
        <div className="mb-3 flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="line-clamp-2 font-display text-lg font-bold">
              {post.title}
            </h2>
            <p className="text-sm text-mute">
              <span data-testid="author">{k.anonymous}</span> · {k.categories[post.category]} · <span className="tabular">{fmt(k.uses, post.uses)}</span>
            </p>
          </div>
          <button ref={closeRef} type="button" onClick={close} aria-label={k.close} className="grid h-11 w-11 place-items-center rounded-full hover:bg-ink/10" data-testid="detail-close">
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <div className="mx-auto w-full max-w-[18rem]">
          <StickerPlayer post={post} k={k} size="large" />
        </div>
        {post.parent && (
          <a href={postPath(post.parent.publicId, lang)} className="mt-2 inline-flex min-h-11 items-center gap-1 self-center text-sm text-emerald underline-offset-4 hover:underline" data-testid="parent-link">
            <Repeat2 size={14} aria-hidden="true" /> {k.remixedFrom}
          </a>
        )}
        <div className="mt-2 flex items-center justify-center gap-1">
          <FavoriteButton id={post.publicId} k={k} />
          <LikeButton post={post} k={k} onError={setNote} />
          <a href={postPath(post.publicId, lang)} className="flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm text-ink-2 hover:bg-ink/10" data-testid="open-page">
            <ExternalLink size={16} aria-hidden="true" /> {k.open}
          </a>
        </div>
        {note && (
          <p className="text-center text-sm text-ink-2" role="status">
            {note}
          </p>
        )}
        <div className="mt-3 flex flex-col gap-3">
          <RemixLink post={post} k={k} />
          <UseActions post={post} k={k} lang={lang} />
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
            <CopyLinkButton id={post.publicId} k={k} lang={lang} />
            <button type="button" onClick={() => setReporting((v) => !v)} aria-expanded={reporting} className="flex min-h-11 items-center gap-2 rounded-full px-3 text-sm text-mute hover:text-ink" data-testid="report-open">
              <Flag size={15} aria-hidden="true" /> {k.report}
            </button>
          </div>
          {reporting && <ReportForm post={post} k={k} />}
        </div>
      </div>
    </div>
  );
}
