import { useEffect, useState, useSyncExternalStore } from 'react';
import { VolumeX, Volume2, Loader2 } from 'lucide-react';
import { useEditor } from '../state/editor';
import { useI18n } from '../i18n';
import type { PlayerDiagnostics } from '../state/player';

/**
 * Why the playing preview may be silent. Blocked or interrupted output gets a tap-to-retry button
 * (the tap itself restarts the sound); a sound still being read, an unreadable one and a video
 * without a sound track get a short note. Silence the user chose shows nothing.
 */
export function SoundStatus() {
  const { player, edit, originalStatus, originalReady, source } = useEditor();
  const { t } = useI18n();
  const snap = useSyncExternalStore(
    (cb) => player.subscribe(cb),
    () => `${player.intent ? 1 : 0}|${player.soundIssue ?? ''}`,
  );
  const [intent, issue] = snap.split('|');
  if (intent !== '1' || !source) return null;

  if (issue === 'blocked' || issue === 'interrupted') {
    return (
      <button
        type="button"
        onClick={() => player.retrySound()}
        className="pointer-events-auto absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full bg-ink/90 px-4 py-2.5 text-sm font-bold text-white shadow-lg ring-1 ring-white/20"
        data-testid="sound-retry"
        data-issue={issue}
        dir="auto"
      >
        <VolumeX size={18} aria-hidden />
        {issue === 'interrupted' ? t.soundInterrupted : t.soundBlocked}
      </button>
    );
  }
  let note: string | null = null;
  let testid = '';
  if (issue === 'unsupported') [note, testid] = [t.soundUnsupported, 'sound-unsupported'];
  else if (edit.audio.clipId === 'original' && (originalStatus === 'pending' || (originalStatus === 'ok' && !originalReady))) [note, testid] = [t.soundLoading, 'sound-loading'];
  else if (edit.audio.clipId === 'original' && (originalStatus === 'failed' || originalStatus === 'unsupported')) [note, testid] = [t.soundFailed, 'sound-failed'];
  else if (edit.audio.clipId === null && originalStatus === 'none') [note, testid] = [t.soundNoTrack, 'sound-no-track'];
  if (!note) return null;
  return (
    <div
      role="status"
      className="pointer-events-none absolute bottom-3 left-1/2 z-10 flex max-w-[90%] -translate-x-1/2 items-center gap-2 rounded-full bg-ink/80 px-3 py-1.5 text-xs font-bold text-white"
      data-testid={testid}
      dir="auto"
    >
      {testid === 'sound-loading' ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <VolumeX size={14} aria-hidden />}
      {note}
    </div>
  );
}

/** Opt-in (`?audiodebug`) local readout of the live sound path: states, levels and error names only. */
export function AudioDiagnosticsPanel() {
  const { player, clip, edit, duration } = useEditor();
  const [d, setD] = useState<PlayerDiagnostics | null>(null);
  const [on] = useState(() => typeof location !== 'undefined' && new URLSearchParams(location.search).has('audiodebug'));
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => setD(player.diagnostics()), 250);
    return () => clearInterval(id);
  }, [on, player]);
  if (!on || !d) return null;
  // Level of the decoded samples the selection uses (before any mixing).
  let srcRms = 0;
  if (clip) {
    const p = clip.pcm;
    const base = p.start ?? 0;
    const i0 = Math.max(0, Math.floor((edit.audio.start - base) * p.sampleRate));
    const i1 = Math.min(p.data.length, i0 + Math.floor(duration * p.sampleRate));
    let s = 0;
    for (let i = i0; i < i1; i += 8) s += p.data[i] * p.data[i];
    srcRms = i1 > i0 ? Math.sqrt(s / Math.ceil((i1 - i0) / 8)) : 0;
  }
  const db = (v: number) => (v > 0 ? `${(20 * Math.log10(v)).toFixed(1)} dB` : '−∞');
  const rows: [string, string][] = [
    ['context', d.context],
    ['audioSession', d.session],
    ['rate / latency', `${d.sampleRate} Hz / ${d.latencyMs} ms`],
    ['clock audio / ui', `${d.clockAudio} / ${d.clockUi}`],
    ['selection samples', clip ? db(srcRms) : 'no sound selected'],
    ['mix peak / here', `${db(d.mixPeak)} / ${db(d.mixRmsHere)}`],
    ['output (pre-speaker)', db(d.outputRms)],
    ['starts', String(d.starts)],
    ['issue', d.issue ?? '—'],
    ['last error', d.lastError ?? '—'],
  ];
  return (
    <div className="ltr pointer-events-none fixed left-2 top-2 z-50 rounded-lg bg-black/85 p-2 font-mono text-[11px] leading-4 text-white" data-testid="live-audio-diagnostics">
      <div className="mb-1 flex items-center gap-1 font-bold">
        <Volume2 size={12} aria-hidden /> audio diagnostics (local only)
      </div>
      {rows.map(([k, v]) => (
        <div key={k}>
          <span className="text-white/60">{k}:</span> {v}
        </div>
      ))}
    </div>
  );
}
