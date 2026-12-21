// Visibility of a finished export. Private is the default and needs nothing from the network.
// "Public" only opens the publication form; the single upload happens on "Post as Anonymous",
// after an explicit, unchecked-by-default consent. The confirmed publication then runs as a
// studio-level job (lib/publishJob.ts): the form gives way to a compact receipt at once, and the
// sheet can be closed while it runs. Never queued in the background beyond this open tab.
import { useEffect, useMemo, useState } from 'react';
import { Globe, Lock, Loader2, ShieldAlert } from 'lucide-react';
import { useI18n } from '../i18n';
import { COMMUNITY_COPY } from '../lib/communityCopy';
import { COMMUNITY_CATEGORIES, LIMITS, type CommunityCategory, type CommunityStatus } from '../lib/communityTypes';
import { getStatus, sha256Of } from '../lib/community';
import { toPublicCaption } from '../lib/publicRep';
import { dismissPublish, isActive, startPublish, warmPoster } from '../lib/publishJob';
import type { Caption } from '../lib/types';
import { AlphaPlayer } from './AlphaPlayer';
import { PublishReceipt, usePublishJob } from './PublishReceipt';
import { Button, cx } from './ui';

export interface PublishSource {
  /** The opaque MP4 (null for a transparent sticker). */
  mp4: File | null;
  /** A transparent sticker: WebP with real alpha and its sound as a separate file. */
  alpha: { visual: File; sound: File | null } | null;
  durationMs: number;
  hasSound: boolean;
  parentPublicId: string | null;
  /** Text layers that may stay editable (null: flattened only). */
  editable: Caption[] | null;
  /** Visible text exists but cannot be offered as editable. */
  flattenedText: boolean;
  /** Renders the same sticker without the given layers (for the editable-text option). */
  renderBase: (without: Set<string>, signal: AbortSignal) => Promise<File>;
}

function useObjectUrl(b: Blob | null) {
  const url = useMemo(() => (b ? URL.createObjectURL(b) : null), [b]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  return url;
}

export function PublishPanel({ src, startPublic = false, onContinue }: { src: PublishSource; startPublic?: boolean; onContinue: () => void }) {
  const { lang } = useI18n();
  const k = COMMUNITY_COPY[lang];
  const visual = src.mp4 ?? src.alpha!.visual;
  const [vis, setVis] = useState<'private' | 'public'>(startPublic ? 'public' : 'private');
  const [status, setStatus] = useState<CommunityStatus | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<CommunityCategory | null>(null);
  const [tags, setTags] = useState('');
  const [editable, setEditable] = useState(false);
  const [base, setBase] = useState<File | null>(null);
  const [baseBusy, setBaseBusy] = useState(false);
  const [consent, setConsent] = useState(false);
  const [playing, setPlaying] = useState(false);
  const job = usePublishJob();
  const mine = !!job && (job.snapshot.files.sticker === visual || job.snapshot.files.alpha === visual);
  const otherRunning = !!job && !mine && isActive(job);
  const previewUrl = useObjectUrl(src.mp4);
  const baseUrl = useObjectUrl(base);

  // The status is asked only once the visitor chose "Public" (no media involved). The poster and
  // the file hashes are prepared locally meanwhile, so the publish tap starts at once.
  useEffect(() => {
    if (vis !== 'public') return;
    warmPoster(visual);
    for (const f of [visual, src.alpha?.sound]) if (f) void sha256Of(f).catch(() => undefined);
    if (status) return;
    let live = true;
    void getStatus().then((s) => live && setStatus(s));
    return () => {
      live = false;
    };
  }, [vis, status, visual, src.alpha]);

  // Render the clean base only when the editable option is switched on.
  useEffect(() => {
    if (!editable || !src.editable || base) return;
    const c = new AbortController();
    setBaseBusy(true);
    src
      .renderBase(new Set(src.editable.map((x) => x.id)), c.signal)
      .then((b) => {
        setBase(b);
        void sha256Of(b).catch(() => undefined);
      })
      .catch(() => !c.signal.aborted && setEditable(false))
      .finally(() => !c.signal.aborted && setBaseBusy(false));
    return () => c.abort();
  }, [editable, src, base]);

  const ready = consent && !!category && !otherRunning && status?.available && !status.uploadsPaused && (!editable || !!base);

  const go = () => {
    if (!category || !consent || !ready) return;
    const tapAt = performance.now();
    // The snapshot: exactly these files and values. Later edits in the studio never reach the post.
    const withBase = editable && !!base && !!src.editable;
    startPublish(
      {
        files: src.alpha ? { alpha: src.alpha.visual, ...(src.alpha.sound ? { sound: src.alpha.sound } : {}) } : withBase ? { sticker: src.mp4!, base: base! } : { sticker: src.mp4! },
        meta: {
          title: title.trim().slice(0, LIMITS.titleMax),
          category,
          tags: tags
            .split(/[,،#\n]/)
            .map((t) => t.trim())
            .filter(Boolean)
            .slice(0, LIMITS.tagsMax),
          durationMs: Math.round(src.durationMs),
          hasSound: src.hasSound && (!src.alpha || !!src.alpha.sound),
          captions: withBase ? src.editable!.map(toPublicCaption) : null,
          parentPublicId: src.parentPublicId,
        },
      },
      tapAt,
    );
  };

  if (job && mine)
    return (
      <section className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-3" aria-label={k.visibility} data-testid="publish-panel">
        <PublishReceipt job={job} onContinue={onContinue} onBackToForm={() => dismissPublish()} />
      </section>
    );

  const option = (v: 'private' | 'public', icon: React.ReactNode, head: string, body: string) => (
    <label className={cx('flex cursor-pointer gap-3 rounded-2xl border-2 p-3 transition-colors', vis === v ? 'border-mint-2 bg-mint-soft/40' : 'border-line hover:border-mint-2/40')}>
      <input type="radio" name="visibility" value={v} checked={vis === v} onChange={() => setVis(v)} className="mt-1 h-4 w-4" data-testid={`visibility-${v}`} />
      <span className="flex flex-col gap-0.5">
        <span className="flex items-center gap-2 font-semibold">
          {icon} {head}
        </span>
        <span className="text-sm text-ink-2">{body}</span>
      </span>
    </label>
  );

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-3" aria-labelledby="visibility-title" data-testid="publish-panel">
      <h3 id="visibility-title" className="font-bold">
        {k.visibility}
      </h3>
      <div role="radiogroup" aria-labelledby="visibility-title" className="flex flex-col gap-2">
        {option('private', <Lock size={16} aria-hidden="true" />, k.privateTitle, k.privateBody)}
        {option('public', <Globe size={16} aria-hidden="true" />, k.publicTitle, k.publicBody)}
      </div>

      {vis === 'public' && (
        <div className="flex flex-col gap-3" data-testid="publish-form">
          {status && !status.available && (
            <p className="rounded-xl bg-paper-2 p-3 text-sm" role="status" data-testid="publish-unavailable">
              {k.unavailable}
            </p>
          )}
          {status?.available && status.uploadsPaused && (
            <p className="rounded-xl bg-paper-2 p-3 text-sm" role="status" data-testid="publish-paused">
              {status.preview ? k.previewReadOnly : k.errors.paused}
            </p>
          )}
          {status?.local && (
            <p className="rounded-xl border border-warn/40 bg-warn/5 p-3 text-sm" role="note" data-testid="test-backend">
              {k.testBackend}
            </p>
          )}
          {otherRunning && (
            <p className="rounded-xl bg-paper-2 p-3 text-sm" role="status" data-testid="publish-other-running">
              {k.jobAnother}
            </p>
          )}
          {src.alpha ? (
            <figure className="flex flex-col items-center gap-2">
              <AlphaPlayer visual={src.alpha.visual} sound={src.alpha.sound} playing={playing} onEnded={() => setPlaying(false)} className="w-48 rounded-2xl border border-line" testid="publish-preview" />
              <Button size="sm" onClick={() => setPlaying((v) => !v)} aria-pressed={playing} data-testid="publish-preview-play">
                {playing ? k.pause : k.playSticker.replace('{title}', '')}
              </Button>
              <figcaption className="max-w-xs text-center text-xs text-mute">{k.transparentPublicPreview}</figcaption>
            </figure>
          ) : (
            <figure className="flex flex-col items-center gap-1">
              {previewUrl && <video src={previewUrl} controls playsInline preload="metadata" className="aspect-square w-48 rounded-2xl bg-black" data-testid="publish-preview" />}
              <figcaption className="text-xs text-mute">{k.publicPreview}</figcaption>
            </figure>
          )}
          {src.alpha && <p className="text-xs text-ink-2" data-testid="publish-transparent-note">{k.publishTransparent}</p>}
          <label className="flex flex-col gap-1 text-sm">
            {k.titleField}
            <input value={title} onChange={(e) => setTitle(e.target.value.slice(0, LIMITS.titleMax))} maxLength={LIMITS.titleMax} className="min-h-11 rounded-xl border border-line bg-paper px-3 text-base" data-testid="publish-title" />
            <span className="text-xs text-mute">{k.titleHint}</span>
          </label>
          <fieldset className="flex flex-col gap-1 text-sm">
            <legend className="mb-1">{k.categoryLabel}</legend>
            <div className="flex flex-wrap gap-2">
              {COMMUNITY_CATEGORIES.map((c) => (
                // `relative`: the visually hidden radio is positioned inside its own pill, so focusing it
                // scrolls only the sheet's body to the pill (never the dialog itself).
                <label key={c} className={cx('relative flex min-h-11 cursor-pointer items-center rounded-full border px-4 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-mint-2', category === c ? 'border-mint-2 bg-mint-soft font-semibold' : 'border-line hover:border-mint-2/50')}>
                  <input type="radio" name="category" value={c} checked={category === c} onChange={() => setCategory(c)} className="sr-only" data-testid={`publish-cat-${c}`} />
                  {k.categories[c]}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex flex-col gap-1 text-sm">
            {k.tagsField}
            <input value={tags} onChange={(e) => setTags(e.target.value.slice(0, 140))} className="min-h-11 rounded-xl border border-line bg-paper px-3 text-base" data-testid="publish-tags" />
          </label>

          {src.editable ? (
            <div className="flex flex-col gap-2 rounded-xl border border-line p-3">
              <label className="flex min-h-11 cursor-pointer items-center gap-3">
                <input type="checkbox" checked={editable} onChange={(e) => setEditable(e.target.checked)} className="h-5 w-5" data-testid="publish-editable" />
                <span className="font-medium">{k.editableToggle}</span>
              </label>
              <p className="text-xs text-ink-2">{k.editableHelp}</p>
              {editable && baseBusy && (
                <p className="flex items-center gap-2 text-sm" role="status">
                  <Loader2 size={16} className="animate-spin" aria-hidden="true" /> {k.editableRendering}
                </p>
              )}
              {editable && baseUrl && (
                <figure className="flex flex-col items-center gap-1">
                  <video src={baseUrl} controls playsInline preload="metadata" className="aspect-square w-40 rounded-xl bg-black" data-testid="publish-base-preview" />
                  <figcaption className="text-center text-xs text-mute">{k.editableBase}</figcaption>
                  <ul className="text-sm" data-testid="publish-editable-texts">
                    {src.editable.map((c) => (
                      <li key={c.id}>«{c.text}»</li>
                    ))}
                  </ul>
                </figure>
              )}
            </div>
          ) : (
            src.flattenedText && <p className="text-xs text-mute" data-testid="publish-flattened">{k.editableUnsupported}</p>
          )}

          <p className="flex gap-2 rounded-xl border border-warn/40 bg-warn/5 p-3 text-sm" data-testid="publish-warning">
            <ShieldAlert size={18} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" /> {k.identifyWarning}
          </p>
          <p className="text-sm leading-relaxed text-ink-2" data-testid="publish-consent-text">
            {k.consentText}
          </p>
          <label className="flex min-h-11 cursor-pointer items-center gap-3">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="h-5 w-5" data-testid="publish-consent" />
            <span className="font-medium">{k.consentBox}</span>
          </label>

          <Button variant="primary" size="lg" onClick={go} disabled={!ready} data-testid="publish-run">
            <Globe size={18} aria-hidden="true" /> {k.publishButton}
          </Button>
        </div>
      )}
    </section>
  );
}
