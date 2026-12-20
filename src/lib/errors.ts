export type ErrorCode =
  | 'unsupported-type'
  | 'audio-as-visual'
  | 'image-decode'
  | 'heic'
  | 'video-codec'
  | 'audio-decode'
  | 'no-audio-track'
  | 'audio-codec'
  | 'segment-failed'
  | 'font-invalid'
  | 'backup-invalid'
  | 'mic-denied'
  | 'mic-missing'
  | 'mic-unsupported'
  | 'mic-busy'
  | 'insecure-context'
  | 'storage-full'
  | 'storage-unavailable'
  | 'encoder-load'
  | 'encoder-failed'
  | 'out-of-memory'
  | 'cancelled'
  | 'too-large'
  | 'unknown';

export class AppError extends Error {
  code: ErrorCode;
  detail?: string;
  constructor(code: ErrorCode, detail?: string) {
    super(code);
    this.code = code;
    this.detail = detail;
  }
}

/** Normalise any thrown value into an AppError with a code the UI can translate. */
export function toAppError(e: unknown, fallback: ErrorCode = 'unknown'): AppError {
  if (e instanceof AppError) return e;
  const name = (e as { name?: string })?.name ?? '';
  const msg = String((e as { message?: string })?.message ?? e ?? '');
  if (name === 'AbortError' || /abort|terminate|cancel/i.test(msg)) return new AppError('cancelled');
  if (name === 'QuotaExceededError' || /quota/i.test(msg)) return new AppError('storage-full', msg);
  if (name === 'NotAllowedError' || name === 'SecurityError') return new AppError('mic-denied', msg);
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return new AppError('mic-missing', msg);
  if (name === 'NotReadableError') return new AppError('mic-busy', msg);
  if (/memory|OOM|Out of bounds|allocation/i.test(msg)) return new AppError('out-of-memory', msg);
  return new AppError(fallback, msg);
}
