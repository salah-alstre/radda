// Download is always offered. Sharing happens only from a separate tap, with files already prepared.

export function downloadFile(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Give the browser time to start the download before releasing the bytes.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function canShareFiles(files: File[]): boolean {
  try {
    return typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files });
  } catch {
    return false;
  }
}

export type ShareOutcome = 'opened' | 'cancelled' | 'unavailable' | 'failed' | 'busy';

// One share sheet at a time: a second tap while it is open would throw InvalidStateError.
let sharing = false;

/**
 * Must be called directly from a user tap. "opened" only means the share sheet was shown and
 * closed without an error: it never proves anything was sent or added as a sticker.
 */
export async function shareFiles(files: File[]): Promise<ShareOutcome> {
  if (!canShareFiles(files)) return 'unavailable';
  if (sharing) return 'busy';
  sharing = true;
  try {
    // Called synchronously from the tap: no await before share(), or iOS drops the user gesture.
    await navigator.share({ files });
    return 'opened';
  } catch (e) {
    const name = (e as { name?: string })?.name;
    if (name === 'AbortError') return 'cancelled';
    if (name === 'NotAllowedError') return 'unavailable';
    if (name === 'InvalidStateError') return 'busy';
    return 'failed';
  } finally {
    sharing = false;
  }
}
