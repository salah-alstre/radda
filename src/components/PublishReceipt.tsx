// What the studio shows while (and after) a confirmed publication runs: a compact receipt in the
// export sheet or the details sheet, and a small status card in the studio itself. The job belongs
// to the studio (lib/publishJob.ts), so closing any of these only minimises it.
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { AlertTriangle, Check, ChevronDown, Copy, Download, ExternalLink, Globe, Loader2, Pencil, Plus, RefreshCw, Share2, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { useEditor } from '../state/editor';
import { COMMUNITY_COPY } from '../lib/communityCopy';
import { permalink } from '../lib/community';
import { canShareFiles, downloadFile, shareFiles } from '../lib/share';
import { cancelPublish, dismissPublish, getPublishJob, isActive, markFeedback, retryPublish, setJobOpen, subscribePublishJob, type JobPhase, type PublishJob } from '../lib/publishJob';
import { Button, IconButton, Modal, cx } from './ui';

export const usePublishJob = () => useSyncExternalStore(subscribePublishJob, getPublishJob, () => null);

const STAGES: JobPhase[] = ['preparing', 'uploading', 'checking'];

function Thumb({ job, size = 'md' }: { job: PublishJob; size?: 'sm' | 'md' }) {
  const visual = job.snapshot.files.sticker ?? job.snapshot.files.alpha;
  // Before the poster exists, the prepared file itself stands in (no extra work on the tap).
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (job.thumb || !visual) return setUrl(null);
    const u = URL.createObjectURL(visual);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [job.thumb, visual]);
  const cls = cx('checker shrink-0 overflow-hidden rounded-xl object-cover', size === 'sm' ? 'h-10 w-10' : 'h-16 w-16');
  if (job.thumb) return <img src={job.thumb} alt="" className={cls} data-testid="job-thumb" />;
  if (url && visual?.type.startsWith('video/')) return <video src={url} muted playsInline preload="metadata" className={cls} />;
  if (url) return <img src={url} alt="" className={cls} />;
  return <span className={cls} />;
}

/** Subtle progress: measured while uploading, indeterminate otherwise (no invented numbers). */
function Progress({ job }: { job: PublishJob }) {
  const { lang } = useI18n();
  const k = COMMUNITY_COPY[lang];
  const at = STAGES.indexOf(job.phase === 'cancelling' ? 'checking' : job.phase);
  return (
    <div className="flex flex-col gap-2">
      <ol className="flex gap-1 text-[11px] text-mute" aria-hidden="true">
        {STAGES.map((s, i) => (
          <li key={s} className={cx('flex flex-1 flex-col gap-1', i <= at && 'text-ink-2')}>
            <span className={cx('h-1 overflow-hidden rounded-full bg-paper-2')}>
              {i < at ? (
                <span className="block h-full w-full bg-mint-2" />
              ) : i === at ? (
                job.phase === 'uploading' && job.ratio !== null ? (
                  <span className="block h-full bg-mint-2 transition-[width] duration-300" style={{ width: `${Math.max(4, Math.round(job.ratio * 100))}%` }} />
                ) : (
                  <span className="indeterminate block h-full w-1/3 rounded-full bg-mint-2" />
                )
              ) : null}
            </span>
            {k.jobStages[s as 'preparing' | 'uploading' | 'checking']}
          </li>
        ))}
      </ol>
    </div>
  );
}

function NewStickerAction({ onDone }: { onDone: () => void }) {
  const ed = useEditor();
  const { t, lang } = useI18n();
  const k = COMMUNITY_COPY[lang];
  const [ask, setAsk] = useState(false);
  const start = () => {
    ed.closeProject();
    onDone();
  };
  if (!ask)
    return (
      <Button variant="ghost" onClick={() => (ed.dirty && ed.source ? setAsk(true) : start())} disabled={!ed.source} data-testid="job-new">
        <Plus size={18} /> {k.jobNew}
      </Button>
    );
  return (
    <div role="alertdialog" aria-label={k.jobNew} className="flex flex-col gap-2 rounded-xl border border-warn/40 bg-warn/5 p-3 text-sm" data-testid="job-new-confirm">
      <p>{k.jobNewUnsaved}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="primary"
          onClick={async () => {
            await ed.save(t.untitled);
            start();
          }}
          data-testid="job-save-new"
        >
          {k.jobSaveAndNew}
        </Button>
        <Button size="sm" onClick={start} data-testid="job-discard-new">
          {k.jobDiscardAndNew}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setAsk(false)}>
          {k.jobBack}
        </Button>
      </div>
    </div>
  );
}

/**
 * The compact receipt: thumbnail, status, the prepared files, and the next steps. `onContinue`
 * returns to the editor (closing the sheet only minimises the job).
 */
export function PublishReceipt({ job, onContinue, onBackToForm }: { job: PublishJob; onContinue: () => void; onBackToForm?: () => void }) {
  const { t, lang } = useI18n();
  const k = COMMUNITY_COPY[lang];
  const [copied, setCopied] = useState<'link' | 'code' | null>(null);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const running = isActive(job);
  const files = [job.snapshot.files.sticker ?? job.snapshot.files.alpha, job.snapshot.files.sound].filter(Boolean) as File[];
  const res = job.result;

  // First visible feedback after the tap, measured once it is painted.
  useLayoutEffect(() => {
    const id = requestAnimationFrame(() => markFeedback());
    return () => cancelAnimationFrame(id);
  }, []);

  const copy = async (text: string, what: 'link' | 'code') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      /* clipboard blocked: the text is selectable */
    }
  };

  return (
    <div className="rise flex flex-col gap-3" data-testid="publish-receipt" data-phase={job.phase} data-timings={JSON.stringify(job.timings)}>
      <div className="flex items-center gap-3">
        <Thumb job={job} />
        <div className="flex min-w-0 flex-1 flex-col gap-1" role="status" aria-live="polite">
          <p className="flex items-center gap-2 font-bold" data-testid="job-status">
            {running ? (
              <Loader2 size={16} className="animate-spin text-mint-2" aria-hidden="true" />
            ) : job.phase === 'failed' ? (
              <AlertTriangle size={16} className="text-warn" aria-hidden="true" />
            ) : job.phase === 'cancelled' ? (
              <X size={16} aria-hidden="true" />
            ) : (
              <Check size={16} className="text-mint-2" aria-hidden="true" />
            )}
            {running && job.phase !== 'cancelling' ? k.jobRunning : k.jobPhase[job.phase]}
          </p>
          {running && <p className="text-xs text-ink-2">{k.jobPhase[job.phase]}</p>}
          {job.phase === 'pending' && <p className="text-xs text-ink-2">{k.pending}</p>}
          {job.phase === 'cancelled' && <p className="text-xs text-ink-2">{k.jobCancelledBody}</p>}
        </div>
      </div>
      {running && <Progress job={job} />}

      {job.phase === 'failed' && (
        <div className="flex flex-col gap-2 rounded-xl border border-warn/40 bg-warn/5 p-3 text-sm" role="alert" data-testid="publish-error">
          <p>{k.errors[job.error ?? 'unknown']}</p>
          <p className="text-ink-2">{k.keptLocal}</p>
          <Button onClick={retryPublish} data-testid="publish-retry">
            <RefreshCw size={16} aria-hidden="true" /> {k.retry}
          </Button>
        </div>
      )}

      {res && (job.phase === 'published' || job.phase === 'pending') && (
        <div className="flex flex-col gap-3" data-testid="publish-done" data-status={res.status}>
          {res.status === 'published' && (
            <div className="flex flex-col gap-1">
              <span className="text-sm text-ink-2">{k.publicLink}</span>
              <div className="flex gap-2">
                <a href={permalink(res.publicId, lang)} target="_blank" rel="noopener" className="ltr flex min-h-11 min-w-0 flex-1 items-center gap-2 truncate rounded-xl border border-line px-3 text-sm" data-testid="publish-link">
                  <ExternalLink size={16} aria-hidden="true" className="shrink-0" /> <span className="truncate">{permalink(res.publicId, lang)}</span>
                </a>
                <Button onClick={() => void copy(permalink(res.publicId, lang), 'link')} aria-label={k.copyLink} data-testid="publish-copy-link">
                  {copied === 'link' ? <Check size={16} /> : <Copy size={16} />}
                </Button>
              </div>
            </div>
          )}
          {res.recoveryCode && (
            <div className="flex flex-col gap-2 rounded-xl border-2 border-mint-2/40 p-3" data-testid="publish-recovery">
              <p className="font-semibold">{k.recoveryTitle}</p>
              <p className="text-sm text-ink-2">{k.recoveryBody}</p>
              <div className="flex gap-2">
                <code className="ltr flex min-h-11 flex-1 select-all items-center justify-center rounded-xl bg-paper-2 px-3 font-mono text-sm tracking-wider" data-testid="publish-recovery-code">
                  {res.recoveryCode}
                </code>
                <Button onClick={() => void copy(res.recoveryCode!, 'code')} aria-label={k.copyCode}>
                  {copied === 'code' ? <Check size={16} /> : <Copy size={16} />}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* The prepared file stays usable whatever happens to the publication. */}
      <div className="flex flex-wrap gap-2" data-testid="job-files">
        {files.map((f) => (
          <div key={f.name} className="flex flex-1 gap-2">
            <Button className="flex-1" onClick={() => downloadFile(f)} aria-label={`${t.download} ${f.name}`} data-testid="job-download">
              <Download size={16} /> {t.download}
              {files.length > 1 && <span className="ltr text-xs font-normal text-mute">.{f.name.split('.').pop()}</span>}
            </Button>
            {canShareFiles([f]) && (
              <Button
                className="flex-1"
                onClick={async () => {
                  const r = await shareFiles([f]);
                  setShareMsg({ cancelled: t.shareCancelled, opened: t.shareDone, failed: t.shareFailed, busy: t.shareBusy, unavailable: t.shareUnavailable }[r]);
                }}
                data-testid="job-share"
              >
                <Share2 size={16} /> {t.share}
              </Button>
            )}
          </div>
        ))}
      </div>
      {shareMsg && (
        <p className="text-xs text-ink-2" role="status">
          {shareMsg}
        </p>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        <Button variant="primary" className="flex-1" onClick={onContinue} data-testid="job-continue">
          <Pencil size={18} /> {k.jobContinue}
        </Button>
        <div className="flex-1">
          <NewStickerAction onDone={onContinue} />
        </div>
      </div>

      {running && (
        <>
          {(job.phase === 'checking' || job.phase === 'cancelling') && <p className="text-xs text-mute">{k.jobCancelChecking}</p>}
          <p className="text-xs text-mute">{k.jobLeaveNote}</p>
          <Button variant="ghost" onClick={cancelPublish} disabled={job.phase === 'cancelling'} data-testid="publish-cancel">
            <X size={16} /> {k.jobCancel}
          </Button>
        </>
      )}
      {job.phase === 'cancelled' && onBackToForm && (
        <Button variant="ghost" onClick={onBackToForm} data-testid="job-back-to-form">
          {k.jobPublishAgain}
        </Button>
      )}
    </div>
  );
}

/**
 * The studio's status card for a publication (shown when no sheet displays it). It opens the
 * details; its close button only minimises it. A finished job can be hidden from the details.
 */
export function PublishStatus({ hidden }: { hidden: boolean }) {
  const { t, lang } = useI18n();
  const k = COMMUNITY_COPY[lang];
  const job = usePublishJob();
  const [mini, setMini] = useState(false);
  useEffect(() => {
    // A change of outcome brings the card back to full size.
    setMini(false);
  }, [job?.phase]);
  if (!job) return null;
  const running = isActive(job);
  return (
    <>
      {!hidden && !job.open && (
        <div className="pointer-events-none fixed inset-x-0 top-16 z-30 flex justify-end px-3" data-testid="publish-status-wrap">
          {mini ? (
            <button type="button" onClick={() => setMini(false)} className="rise pointer-events-auto flex h-11 items-center gap-2 rounded-full border border-line bg-surface px-3 text-sm font-bold shadow-lg" aria-label={`${k.jobDetails}: ${k.jobPhase[job.phase]}`} data-testid="publish-status-mini">
              {running ? <Loader2 size={16} className="animate-spin text-mint-2" /> : <Globe size={16} className="text-mint-2" />}
              <span className="sr-only">{k.jobPhase[job.phase]}</span>
            </button>
          ) : (
            <div className="rise pointer-events-auto flex w-full max-w-xs items-center gap-2 rounded-2xl border border-line bg-surface p-2 shadow-xl" role="status" aria-live="polite" data-testid="publish-status" data-phase={job.phase}>
              <button type="button" onClick={() => setJobOpen(true)} className="flex min-w-0 flex-1 items-center gap-2 text-start" data-testid="publish-status-open">
                <Thumb job={job} size="sm" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-bold">{running && job.phase !== 'cancelling' ? k.jobRunning : k.jobPhase[job.phase]}</span>
                  {running && (
                    <span className="h-1 overflow-hidden rounded-full bg-paper-2">
                      {job.phase === 'uploading' && job.ratio !== null ? <span className="block h-full bg-mint-2 transition-[width] duration-300" style={{ width: `${Math.max(4, Math.round(job.ratio * 100))}%` }} /> : <span className="indeterminate block h-full w-1/3 rounded-full bg-mint-2" />}
                    </span>
                  )}
                  {!running && <span className="truncate text-xs text-mute">{k.jobDetails}</span>}
                </span>
              </button>
              <IconButton label={k.jobMinimize} onClick={() => setMini(true)} data-testid="publish-status-minimize">
                <ChevronDown size={18} />
              </IconButton>
            </div>
          )}
        </div>
      )}
      <Modal open={!hidden && job.open} onClose={() => setJobOpen(false)} title={k.jobDetails} closeLabel={t.close} testid="publish-details">
        <div className="flex flex-col gap-3">
          <PublishReceipt job={job} onContinue={() => setJobOpen(false)} />
          {!running && (
            <Button
              variant="ghost"
              onClick={() => {
                setJobOpen(false);
                dismissPublish();
              }}
              data-testid="job-dismiss"
            >
              {k.jobDismiss}
            </Button>
          )}
        </div>
      </Modal>
    </>
  );
}
