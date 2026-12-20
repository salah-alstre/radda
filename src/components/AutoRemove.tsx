import { useEffect, useRef, useState } from 'react';
import { Loader2, Wand2, X } from 'lucide-react';
import { useEditor } from '../state/editor';
import { useI18n } from '../i18n';
import { segmentForeground } from '../lib/segment';
import { toAppError } from '../lib/errors';
import { Button, Field } from './ui';

const USED_KEY = 'radda.segmentUsed';

/** Automatic background removal for still pictures; result becomes the editable keep-mask. */
export function AutoRemove() {
  const ed = useEditor();
  const { t, err } = useI18n();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => () => ctl.current?.abort(), []);
  const src = ed.source;
  if (!src) return null;
  const still = src.kind === 'image';

  const run = async () => {
    const frame = ed.player.currentFrame();
    if (!frame) return;
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    setBusy(true);
    setDone(null);
    ed.setError(null);
    try {
      const r = await segmentForeground(frame, src.width, src.height, c.signal);
      ed.applyMask(r.mask);
      localStorage.setItem(USED_KEY, '1');
      setDone(r.inferMs + r.loadMs);
    } catch (e) {
      if ((e as DOMException)?.name !== 'AbortError') ed.setError(toAppError(e, 'segment-failed'));
    } finally {
      if (ctl.current === c) {
        ctl.current = null;
        setBusy(false);
      }
    }
  };

  return (
    <Field label={t.autoRemove}>
      {still ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" size="sm" onClick={run} disabled={busy} data-testid="auto-remove">
              {busy ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />}
              {busy ? t.autoRemoveBusy : t.autoRemoveRun}
            </Button>
            {busy && (
              <Button size="sm" variant="ghost" onClick={() => ctl.current?.abort()} data-testid="auto-remove-cancel">
                <X size={16} /> {t.cancel}
              </Button>
            )}
          </div>
          {busy && !localStorage.getItem(USED_KEY) && <p className="text-xs text-mute">{t.autoRemoveFirst}</p>}
          {done !== null && (
            <p className="text-xs text-mint-2" role="status" data-testid="auto-remove-done">
              {t.autoRemoveDone.replace('{ms}', (done / 1000).toFixed(1))}
            </p>
          )}
          {ed.error?.code === 'segment-failed' && <p className="text-xs text-danger">{err('segment-failed')}</p>}
          <p className="text-xs text-mute">{t.autoRemoveNote}</p>
        </>
      ) : (
        <p className="text-sm text-mute" data-testid="auto-remove-still-only">
          {t.autoRemoveStillOnly}
        </p>
      )}
    </Field>
  );
}
