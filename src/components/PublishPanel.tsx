// Visibility of a finished export. Private is the default and needs nothing from the network.
// "Public" only opens the publication form; the single upload happens on "Post as Anonymous",
// after an explicit, unchecked-by-default consent. Never queued in the background.
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, ExternalLink, Globe, Lock, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import { useI18n } from '../i18n';
import { COMMUNITY_COPY } from '../lib/communityCopy';
import { COMMUNITY_CATEGORIES, LIMITS, type CommunityCategory, type CommunityStatus, type PublishResult } from '../lib/communityTypes';
import { CommunityError, cancelUpload, getStatus, newClientKey, permalink, publish, rememberMine, type PublishStep } from '../lib/community';
import { makePoster, toPublicCaption } from '../lib/publicRep';
import type { Caption } from '../lib/types';
import { Button, cx } from './ui';

export interface PublishSource {
  mp4: File;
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

export function PublishPanel({ src, startPublic = false }: { src: PublishSource; startPublic?: boolean }) {
  const { lang } = useI18n();
  const k = COMMUNITY_COPY[lang];
  const [vis, setVis] = useState<'private' | 'public'>(startPublic ? 'public' : 'private');
  const [status, setStatus] = useState<CommunityStatus | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<CommunityCategory | null>(null);
  const [tags, setTags] = useState('');
  const [editable, setEditable] = useState(false);
  const [base, setBase] = useState<File | null>(null);
  const [baseBusy, setBaseBusy] = useState(false);
  const [consent, setConsent] = useState(false);
  const [phase, setPhase] = useState<'form' | 'busy' | 'error' | 'done'>('form');
  const [step, setStep] = useState<PublishStep>('prepare');
  const [ratio, setRatio] = useState(0);
  const [error, setError] = useState('');
  const [result, setResult] = useState<PublishResult | null>(null);
  const [copied, setCopied] = useState<'link' | 'code' | null>(null);
  // One key per publication attempt: retries and double taps resume instead of posting twice.
  const key = useRef(newClientKey());
  const ctrl = useRef<AbortController | null>(null);
  const uploadId = useRef<string | null>(null);
  const previewUrl = useObjectUrl(src.mp4);
  const baseUrl = useObjectUrl(base);

  // The status is asked only once the visitor chose "Public" (no media involved).
  useEffect(() => {
    if (vis !== 'public' || status) return;
    let live = true;
    void getStatus().then((s) => live && setStatus(s));
    return () => {
      live = false;
    };
  }, [vis, status]);

  // Render the clean base only when the editable option is switched on.
  useEffect(() => {
    if (!editable || !src.editable || base) return;
    const c = new AbortController();
    setBaseBusy(true);
    src
      .renderBase(new Set(src.editable.map((x) => x.id)), c.signal)
      .then(setBase)
      .catch(() => !c.signal.aborted && setEditable(false))
      .finally(() => !c.signal.aborted && setBaseBusy(false));
    return () => c.abort();
  }, [editable, src, base]);

  useEffect(() => () => ctrl.current?.abort(), []);

  const ready = consent && !!category && phase === 'form' && status?.available && !status.uploadsPaused && (!editable || !!base);

  const go = async () => {
    if (!category || !consent) return;
    setPhase('busy');
    setError('');
    const c = new AbortController();
    ctrl.current = c;
    try {
      const poster = await makePoster(src.mp4);
      const res = await publish(
        {
          clientKey: key.current,
          title: title.trim().slice(0, LIMITS.titleMax),
          category,
          tags: tags
            .split(/[,،#\n]/)
            .map((t) => t.trim())
            .filter(Boolean)
            .slice(0, LIMITS.tagsMax),
          durationMs: Math.round(src.durationMs),
          hasSound: src.hasSound,
          files: editable && base ? { sticker: src.mp4, poster, base } : { sticker: src.mp4, poster },
          captions: editable && base && src.editable ? src.editable.map(toPublicCaption) : null,
          parentPublicId: src.parentPublicId,
        },
        (s, r) => {
          setStep(s);
          setRatio(r);
        },
        c.signal,
        (id) => (uploadId.current = id),
      );
      rememberMine(res.publicId);
      setResult(res);
      setPhase('done');
    } catch (e) {
      if (c.signal.aborted) {
        if (uploadId.current) void cancelUpload(uploadId.current);
        uploadId.current = null;
        key.current = newClientKey();
        setPhase('form');
        return;
      }
      setError(k.errors[e instanceof CommunityError ? e.code : 'unknown']);
      setPhase('error');
    } finally {
      ctrl.current = null;
    }
  };

  const copy = async (text: string, what: 'link' | 'code') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      /* clipboard blocked: the text is selectable */
    }
  };

  const option = (v: 'private' | 'public', icon: React.ReactNode, head: string, body: string) => (
    <label className={cx('flex cursor-pointer gap-3 rounded-2xl border-2 p-3 transition-colors', vis === v ? 'border-mint-2 bg-mint-soft/40' : 'border-line hover:border-mint-2/40', phase !== 'form' && 'pointer-events-none opacity-70')}>
      <input type="radio" name="visibility" value={v} checked={vis === v} onChange={() => setVis(v)} disabled={phase !== 'form'} className="mt-1 h-4 w-4" data-testid={`visibility-${v}`} />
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

      {vis === 'public' && phase !== 'done' && (
        <div className="flex flex-col gap-3" data-testid="publish-form">
          {status && !status.available && (
            <p className="rounded-xl bg-paper-2 p-3 text-sm" role="status" data-testid="publish-unavailable">
              {k.unavailable}
            </p>
          )}
          {status?.available && status.uploadsPaused && (
            <p className="rounded-xl bg-paper-2 p-3 text-sm" role="status" data-testid="publish-paused">
              {k.errors.paused}
            </p>
          )}
          {status?.local && (
            <p className="rounded-xl border border-warn/40 bg-warn/5 p-3 text-sm" role="note" data-testid="test-backend">
              {k.testBackend}
            </p>
          )}
          <figure className="flex flex-col items-center gap-1">
            {previewUrl && <video src={previewUrl} controls playsInline preload="metadata" className="aspect-square w-48 rounded-2xl bg-black" data-testid="publish-preview" />}
            <figcaption className="text-xs text-mute">{k.publicPreview}</figcaption>
          </figure>
          <label className="flex flex-col gap-1 text-sm">
            {k.titleField}
            <input value={title} onChange={(e) => setTitle(e.target.value.slice(0, LIMITS.titleMax))} maxLength={LIMITS.titleMax} className="min-h-11 rounded-xl border border-line bg-paper px-3 text-base" data-testid="publish-title" />
            <span className="text-xs text-mute">{k.titleHint}</span>
          </label>
          <fieldset className="flex flex-col gap-1 text-sm">
            <legend className="mb-1">{k.categoryLabel}</legend>
            <div className="flex flex-wrap gap-2">
              {COMMUNITY_CATEGORIES.map((c) => (
                <label key={c} className={cx('flex min-h-11 cursor-pointer items-center rounded-full border px-4', category === c ? 'border-mint-2 bg-mint-soft font-semibold' : 'border-line')}>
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
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} disabled={phase === 'busy'} className="h-5 w-5" data-testid="publish-consent" />
            <span className="font-medium">{k.consentBox}</span>
          </label>

          {phase === 'busy' ? (
            <div className="flex flex-col gap-2" role="status" aria-live="polite" data-testid="publish-progress">
              <p className="flex items-center gap-2 text-sm">
                <Loader2 size={16} className="animate-spin" aria-hidden="true" /> {k.publishSteps[step]}
              </p>
              <div className="h-2 overflow-hidden rounded-full bg-paper-2">
                <div className="h-full bg-mint-2 transition-[width]" style={{ width: `${Math.round((step === 'upload' ? ratio : step === 'prepare' ? 0.05 : 1) * 100)}%` }} />
              </div>
              <Button variant="ghost" onClick={() => ctrl.current?.abort()} data-testid="publish-cancel">
                {k.cancel}
              </Button>
            </div>
          ) : (
            <Button variant="primary" size="lg" onClick={go} disabled={!ready} data-testid="publish-run">
              <Globe size={18} aria-hidden="true" /> {k.publishButton}
            </Button>
          )}
          {phase === 'error' && (
            <div className="flex flex-col gap-2 rounded-xl border border-warn/40 bg-warn/5 p-3 text-sm" role="alert" data-testid="publish-error">
              <p className="flex gap-2">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> {error}
              </p>
              <p className="text-ink-2">{k.keptLocal}</p>
              <Button onClick={() => void go()} data-testid="publish-retry">
                <RefreshCw size={16} aria-hidden="true" /> {k.retry}
              </Button>
            </div>
          )}
        </div>
      )}

      {phase === 'done' && result && (
        <div className="flex flex-col gap-3" role="status" data-testid="publish-done" data-status={result.status}>
          <p className="flex items-center gap-2 font-semibold text-mint-2">
            <Check size={18} aria-hidden="true" /> {result.status === 'pending' ? k.pending : k.published}
          </p>
          {result.status === 'published' && (
            <div className="flex flex-col gap-1">
              <span className="text-sm text-ink-2">{k.publicLink}</span>
              <div className="flex gap-2">
                <a href={permalink(result.publicId, lang)} target="_blank" rel="noopener" className="ltr flex min-h-11 min-w-0 flex-1 items-center gap-2 truncate rounded-xl border border-line px-3 text-sm" data-testid="publish-link">
                  <ExternalLink size={16} aria-hidden="true" className="shrink-0" /> <span className="truncate">{permalink(result.publicId, lang)}</span>
                </a>
                <Button onClick={() => void copy(permalink(result.publicId, lang), 'link')} aria-label={k.copyLink} data-testid="publish-copy-link">
                  {copied === 'link' ? <Check size={16} /> : <Copy size={16} />}
                </Button>
              </div>
            </div>
          )}
          {result.recoveryCode && (
            <div className="flex flex-col gap-2 rounded-xl border-2 border-mint-2/40 p-3" data-testid="publish-recovery">
              <p className="font-semibold">{k.recoveryTitle}</p>
              <p className="text-sm text-ink-2">{k.recoveryBody}</p>
              <div className="flex gap-2">
                <code className="ltr flex min-h-11 flex-1 select-all items-center justify-center rounded-xl bg-paper-2 px-3 font-mono text-sm tracking-wider" data-testid="publish-recovery-code">
                  {result.recoveryCode}
                </code>
                <Button onClick={() => void copy(result.recoveryCode!, 'code')} aria-label={k.copyCode}>
                  {copied === 'code' ? <Check size={16} /> : <Copy size={16} />}
                </Button>
              </div>
            </div>
          )}
          <p className="text-sm text-ink-2">{k.keptLocal}</p>
        </div>
      )}
    </section>
  );
}
