// A confirmed community publication, owned by the studio rather than by the export sheet: it keeps
// running when the sheet is closed, minimised or the project changes in this tab. What it sends is a
// snapshot taken at the moment of confirmation (the exact rendered files and the form's values), so
// later edits never reach the post.
//
// Rules kept from the publish form: nothing is uploaded before the explicit confirmation; a job is
// never resumed after a reload or reconnect (it lives in memory only); retries reuse the same client
// key, so a double tap or a retry can never create a second post; the recovery code stays in memory,
// never in logs, URLs or notifications.
import { CommunityError, cancelUpload, newClientKey, newRecoveryCode, publish, rememberMine, uploadStatus, type PublishInput, type PublishStep } from './community';
import type { CommunityErrorCode, MediaKind, PublishResult } from './communityTypes';
import { makePoster } from './publicRep';

export type JobPhase = 'preparing' | 'uploading' | 'checking' | 'published' | 'pending' | 'failed' | 'cancelling' | 'cancelled';

export interface PublishSnapshot {
  /** The approved rendered files (an MP4 sticker, or a transparent WebP and its sound). */
  files: Partial<Record<Exclude<MediaKind, 'poster'>, File>>;
  meta: Omit<PublishInput, 'clientKey' | 'files'>;
}

export interface PublishJob {
  id: string;
  phase: JobPhase;
  /** Upload progress 0..1 when measured; null shows an indeterminate indicator. */
  ratio: number | null;
  snapshot: PublishSnapshot;
  /** Object URL of the poster (thumbnail), once made. */
  thumb: string | null;
  result: PublishResult | null;
  error: CommunityErrorCode | null;
  /** The details sheet is open (closing it only minimises the job). */
  open: boolean;
  /** Milliseconds per part, measured: poster, hash, create, transfer, finalize; and tap→feedback. */
  timings: Record<string, number>;
  startedAt: number;
}

type Listener = () => void;
const listeners = new Set<Listener>();
let job: PublishJob | null = null;
let ctrl: AbortController | null = null;
let clientKey = '';
let uploadId: string | null = null;
let poster: Blob | null = null;

const emit = () => listeners.forEach((f) => f());
const set = (p: Partial<PublishJob>) => {
  if (!job) return;
  job = { ...job, ...p };
  emit();
};

export const getPublishJob = () => job;
export function subscribePublishJob(f: Listener) {
  listeners.add(f);
  return () => void listeners.delete(f);
}

export const isActive = (j: PublishJob | null) => !!j && (j.phase === 'preparing' || j.phase === 'uploading' || j.phase === 'checking' || j.phase === 'cancelling');

const STEP_PHASE: Record<PublishStep, JobPhase> = { prepare: 'preparing', upload: 'uploading', check: 'checking', done: 'checking' };

// Leaving the page stops an upload in progress: the browser asks first.
const beforeUnload = (e: BeforeUnloadEvent) => {
  if (!isActive(job)) return;
  e.preventDefault();
  e.returnValue = '';
};

async function run() {
  if (!job) return;
  const c = new AbortController();
  ctrl = c;
  const snap = job.snapshot;
  const timings = { ...job.timings };
  set({ phase: 'preparing', ratio: null, error: null });
  try {
    const visual = snap.files.sticker ?? snap.files.alpha!;
    if (!poster) {
      const t0 = performance.now();
      poster = await makePoster(visual, c.signal);
      timings.poster = Math.round(performance.now() - t0);
      if (job && !job.thumb) set({ thumb: URL.createObjectURL(poster), timings });
    }
    const res = await publish(
      { ...snap.meta, clientKey, files: { ...snap.files, poster } },
      (step, r) => {
        if (c.signal.aborted) return;
        set({ phase: STEP_PHASE[step], ratio: step === 'upload' ? r : null });
      },
      c.signal,
      (id) => (uploadId = id),
      (part, ms) => {
        timings[part] = ms;
        set({ timings: { ...timings } });
      },
    );
    await finish(res);
  } catch (e) {
    if (c.signal.aborted) return settleCancel();
    set({ phase: 'failed', error: e instanceof CommunityError ? e.code : 'unknown', ratio: null });
  } finally {
    if (ctrl === c) ctrl = null;
  }
}

async function finish(res: PublishResult) {
  rememberMine(res.publicId);
  // The server shows a recovery code once. If that answer was lost (a retry found the post already
  // made), the owner gets a fresh one so the code stays available here.
  let code = res.recoveryCode;
  if (!code) code = await newRecoveryCode(res.publicId).then((r) => r.recoveryCode, () => null);
  set({ phase: res.status === 'pending' ? 'pending' : 'published', result: { ...res, recoveryCode: code }, ratio: 1 });
}

/** After a cancel: the server may already hold the post. Read it back before saying "cancelled". */
async function settleCancel() {
  const id = uploadId;
  try {
    if (id) {
      const s = await uploadStatus(id);
      if (s.post) {
        // It was published after all: issue a fresh recovery code to this owner (the first one was lost).
        return finish({ publicId: s.post.publicId, status: s.post.status, recoveryCode: null });
      }
      await cancelUpload(id);
    }
  } catch {
    /* offline: the server drops unfinished uploads on its own */
  }
  uploadId = null;
  clientKey = newClientKey(); // a later "Publish" is a new, independent attempt
  set({ phase: 'cancelled', ratio: null });
}

/**
 * Start publishing a confirmed snapshot. Only one publication runs at a time; a second tap while
 * one runs returns the running job instead of starting another.
 */
export function startPublish(snapshot: PublishSnapshot, tapAt = performance.now()): PublishJob {
  if (job && isActive(job)) return job;
  if (job?.thumb) URL.revokeObjectURL(job.thumb);
  clientKey = newClientKey();
  uploadId = null;
  poster = null;
  job = { id: clientKey.slice(0, 8), phase: 'preparing', ratio: null, snapshot, thumb: null, result: null, error: null, open: false, timings: {}, startedAt: tapAt };
  addEventListener('beforeunload', beforeUnload);
  emit();
  void run();
  return job;
}

/** Record when the first visible feedback appeared (for the tap→feedback measurement). */
export function markFeedback(at = performance.now()) {
  if (job && job.timings.feedback === undefined) set({ timings: { ...job.timings, feedback: Math.round(at - job.startedAt) } });
}

/** Retry a failed publication: same files, same poster, same client key (never a duplicate post). */
export function retryPublish() {
  if (!job || job.phase !== 'failed') return;
  void run();
}

/** Cancel is its own action. Once finalising has started, the outcome is read back first. */
export function cancelPublish() {
  if (!job || !isActive(job) || job.phase === 'cancelling') return;
  set({ phase: 'cancelling' });
  if (ctrl) ctrl.abort();
  else void settleCancel();
}

export function setJobOpen(open: boolean) {
  set({ open });
}

/** Forget a finished job (its files stay wherever the user saved them). */
export function dismissPublish() {
  if (!job || isActive(job)) return;
  if (job.thumb) URL.revokeObjectURL(job.thumb);
  job = null;
  poster = null;
  removeEventListener('beforeunload', beforeUnload);
  emit();
}

/** Prepare the poster ahead of the tap (local work only; nothing is sent). */
export function warmPoster(file: File) {
  void makePoster(file).catch(() => undefined);
}
