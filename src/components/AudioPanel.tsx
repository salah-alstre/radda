import { useEffect, useRef, useState } from 'react';
import { Check, FileAudio, Film, Layers, Loader2, Mic, Play, RotateCcw, Square, Trash2, VolumeX, Wand2 } from 'lucide-react';
import { useEditor } from '../state/editor';
import { useI18n } from '../i18n';
import { EFFECTS, effectPcm } from '../lib/effects';
import { MicRecorder, type Recording } from '../lib/recorder';
import { audioWindow, decodeAudioFile } from '../lib/audioExtract';
import { toAppError } from '../lib/errors';
import { newId } from '../lib/storage';
import { SAMPLE_RATE } from '../lib/types';
import { Button, Field, cx } from './ui';
import { SoundLayerControls, SoundLayerList } from './SoundLayers';
import { MAIN_TRACK } from '../lib/audioMix';

const MAX_REC = 30;

function RecorderBox() {
  const ed = useEditor();
  const { t } = useI18n();
  const rec = useRef<MicRecorder | null>(null);
  const [state, setState] = useState<'idle' | 'starting' | 'recording' | 'review'>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [take, setTake] = useState<Recording | null>(null);
  const audioEl = useRef<HTMLAudioElement | null>(null);
  const takeUrl = useRef<string | null>(null);

  // Always release the microphone when this box unmounts.
  useEffect(
    () => () => {
      rec.current?.release();
      if (takeUrl.current) URL.revokeObjectURL(takeUrl.current);
      audioEl.current?.pause();
    },
    [],
  );

  useEffect(() => {
    if (state !== 'recording') return;
    let raf = 0;
    const loop = () => {
      const r = rec.current;
      if (!r) return;
      setElapsed(r.elapsed);
      setLevel(r.readLevel());
      if (r.elapsed >= MAX_REC) void stop();
      else raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [state]);

  const start = async () => {
    ed.setError(null);
    ed.player.pause();
    setState('starting');
    const r = new MicRecorder();
    rec.current = r;
    try {
      await r.start();
      setState('recording');
    } catch (e) {
      r.release();
      rec.current = null;
      setState('idle');
      ed.setError(toAppError(e, 'mic-denied'));
    }
  };

  const stop = async () => {
    const r = rec.current;
    if (!r) return;
    const result = await r.stop();
    rec.current = null;
    if (takeUrl.current) URL.revokeObjectURL(takeUrl.current);
    takeUrl.current = URL.createObjectURL(result.blob);
    setTake(result);
    setState('review');
  };

  const replay = () => {
    if (!takeUrl.current) return;
    audioEl.current?.pause();
    audioEl.current = new Audio(takeUrl.current);
    void audioEl.current.play();
  };

  const discard = () => {
    audioEl.current?.pause();
    if (takeUrl.current) URL.revokeObjectURL(takeUrl.current);
    takeUrl.current = null;
    setTake(null);
    setState('idle');
  };

  const use = async () => {
    if (!take) return;
    audioEl.current?.pause();
    ed.setBusy('decode');
    try {
      const pcm = await decodeAudioFile(take.blob, 'mic', ed.settings.lowMemory);
      ed.addClip({ id: newId(), origin: 'mic', name: 'mic', pcm, blob: take.blob });
      discard();
    } catch (e) {
      ed.setError(toAppError(e, 'audio-decode'));
    } finally {
      ed.setBusy(null);
    }
  };

  return (
    <div className="rounded-2xl border border-line bg-surface p-3">
      {state === 'idle' || state === 'starting' ? (
        <Button variant="dark" className="w-full" onClick={start} disabled={state === 'starting'} data-testid="record-start">
          <Mic size={18} /> {t.record}
        </Button>
      ) : state === 'recording' ? (
        <div className="flex items-center gap-3">
          <span className="pulse-dot h-3 w-3 rounded-full bg-danger" aria-hidden />
          <span className="ltr tabular text-lg font-bold" aria-live="polite">
            {elapsed.toFixed(1)}s
          </span>
          <div className="h-2 flex-1 overflow-hidden rounded bg-paper-2" aria-hidden>
            <div className="h-full bg-mint-2 transition-[width]" style={{ width: `${Math.min(100, level * 140)}%` }} />
          </div>
          <Button variant="danger" onClick={stop} data-testid="record-stop">
            <Square size={16} /> {t.stop}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={replay}>
            <Play size={16} /> {t.replay}
          </Button>
          <Button size="sm" onClick={start}>
            <RotateCcw size={16} /> {t.retake}
          </Button>
          <Button size="sm" variant="danger" onClick={discard}>
            <Trash2 size={16} /> {t.discard}
          </Button>
          <Button size="sm" variant="primary" onClick={use} data-testid="record-use">
            <Check size={16} /> {t.useRecording}
          </Button>
          <span className="ltr tabular self-center text-sm text-mute">{take?.seconds.toFixed(1)}s</span>
        </div>
      )}
      <p className="mt-2 text-xs text-mute">{t.micPrivacy}</p>
    </div>
  );
}

/** Progress, errors, retry and diagnostics for the video's own sound. */
function OriginalAudioStatus() {
  const ed = useEditor();
  const { t, err } = useI18n();
  const { originalStatus: st, audioProgress: p, audioDiag: d, audioError, source } = ed;
  const [, tick] = useState(0);
  useEffect(() => {
    if (st !== 'pending') return;
    const id = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(id);
  }, [st]);
  const long = !!source && audioWindow(source.duration, 0) !== null;
  const diag = d && (
    <details className="mt-2 text-xs text-mute" data-testid="audio-diagnostics">
      <summary className="cursor-pointer font-bold">{t.diagnostics}</summary>
      <dl className="ltr mt-1 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-start">
        <dt>{t.diagContainer}</dt>
        <dd>
          {d.container ?? '?'} · {d.sizeMB} MB
        </dd>
        <dt>{t.diagTracks}</dt>
        <dd data-testid="audio-tracks">
          {d.tracks.length ? d.tracks.map((x) => `#${x.index} ${x.codec} ${x.channels}ch ${x.sampleRate}Hz${x.decodable === false ? ' (no WebCodecs)' : ''}`).join(' | ') : t.diagNone}
        </dd>
        {d.window && (
          <>
            <dt>window</dt>
            <dd>
              {d.window.start.toFixed(1)}–{d.window.end.toFixed(1)} s
            </dd>
          </>
        )}
        <dt>{t.diagAttempts}</dt>
        <dd>
          <ul>
            {d.attempts.map((a, i) => (
              <li key={i} data-testid="audio-attempt" data-ok={a.ok} data-method={a.method}>
                {a.ok ? '✓' : '✗'} {a.method}
                {a.track !== undefined ? ` #${a.track}` : ''} · {a.ms} ms{a.error ? ` · ${a.error}` : ''}
              </li>
            ))}
          </ul>
        </dd>
      </dl>
    </details>
  );
  if (st === 'pending') {
    const secs = p ? (performance.now() - p.startedAt) / 1000 : 0;
    return (
      <div className="rounded-2xl bg-paper-2 p-3 text-sm" role="status" aria-live="polite" data-testid="audio-extracting">
        <div className="flex items-center gap-2 font-bold">
          <Loader2 size={16} className="animate-spin" aria-hidden /> {t.origPending}
        </div>
        {p && (
          <div className="mt-1 flex items-center gap-2 text-xs text-mute">
            <span>{t.origStage[p.stage]}</span>
            <div className="h-1.5 flex-1 overflow-hidden rounded bg-paper" aria-hidden>
              <div className="h-full bg-mint-2" style={{ width: `${Math.round(p.ratio * 100)}%` }} />
            </div>
            <span className="ltr tabular">{secs.toFixed(1)}s</span>
          </div>
        )}
        <Button size="sm" className="mt-2" onClick={ed.cancelAudioExtraction}>
          {t.cancel}
        </Button>
      </div>
    );
  }
  if (st === 'none')
    return (
      <div className="text-sm text-mute" data-testid="audio-none-note">
        {t.noOriginal}
        {diag}
      </div>
    );
  if (st === 'failed' || st === 'unsupported') {
    return (
      <div className="rounded-2xl border border-danger/30 bg-paper-2 p-3 text-sm" role="alert" data-testid="audio-failed" data-status={st}>
        <p className="font-bold">{st === 'unsupported' ? t.origUnsupported.replace('{codec}', audioError?.detail ?? '?') : t.origFailed}</p>
        {st === 'failed' && audioError && audioError.code !== 'audio-decode' && <p className="text-xs text-mute">{err(audioError.code)}</p>}
        <div className="mt-2 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => ed.retryOriginal()} data-testid="audio-retry">
            <RotateCcw size={16} /> {t.retry}
          </Button>
          <Button size="sm" onClick={() => ed.retryOriginal(true)} data-testid="audio-retry-ffmpeg">
            {t.tryLocalDecoder}
          </Button>
        </div>
        {diag}
      </div>
    );
  }
  if (st === 'ok')
    return (
      <div className="text-xs text-mute" data-testid="audio-ok">
        {long && <p>{t.audioWindowNote}</p>}
        {diag}
      </div>
    );
  return null;
}

export function AudioPanel({ selected, setSelected }: { selected: string; setSelected: (id: string) => void }) {
  const ed = useEditor();
  const { t, lang } = useI18n();
  const { edit, clips, clip, originalStatus, source } = ed;
  const a = edit.audio;
  const fileRef = useRef<HTMLInputElement>(null);
  const layerFileRef = useRef<HTMLInputElement>(null);
  const videoAudioRef = useRef<HTMLInputElement>(null);
  const original = clips.find((c) => c.origin === 'original');
  const playheadAt = () => Math.round(Math.min(ed.player.time, Math.max(0, ed.duration - 0.05)) * 100) / 100;

  const importAudio = async (file: File, asLayer = false) => {
    ed.setError(null);
    ed.setBusy('decode');
    try {
      // Same engine as the original sound: real stream inspection, WebCodecs, browser, then FFmpeg.
      const pcm = await decodeAudioFile(file, file.name, ed.settings.lowMemory);
      const id = ed.addClip({ id: newId(), origin: 'file', name: file.name, pcm, blob: file }, asLayer ? { asLayer: true, offset: playheadAt() } : {});
      setSelected(id ?? MAIN_TRACK);
    } catch (e) {
      ed.setError(toAppError(e, 'audio-decode'));
    } finally {
      ed.setBusy(null);
    }
  };

  const addEffect = (id: string) => {
    const pcm = effectPcm(id, SAMPLE_RATE);
    if (!pcm) return;
    // Effects are layered at the current playhead so they land on the moment being viewed.
    const layer = ed.addClip({ id: newId(), origin: 'effect', name: id, pcm, effectId: id }, { asLayer: true, offset: playheadAt() });
    if (layer) setSelected(layer);
  };

  const chip = (active: boolean) => cx('flex min-h-12 items-center gap-2 rounded-2xl px-3 text-sm font-bold text-start', active ? 'bg-mint-soft text-ink ring-2 ring-mint-2' : 'bg-paper-2 hover:bg-line');

  return (
    <div className="flex flex-col gap-5">
      <Field label={t.mainSound}>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={chip(!a.clipId)} aria-pressed={!a.clipId} onClick={() => ed.selectClip(null)} data-testid="audio-none">
            <VolumeX size={18} /> {t.noAudio}
          </button>
          {source?.kind === 'video' && (
            <button type="button" className={chip(clip?.origin === 'original')} aria-pressed={clip?.origin === 'original'} disabled={!original && originalStatus === 'none'} onClick={() => (original ? ed.selectClip(original.id) : originalStatus !== 'pending' && ed.retryOriginal())} data-testid="audio-original">
              <Film size={18} /> {t.originalAudio}
              {originalStatus === 'pending' && <Loader2 size={16} className="animate-spin" aria-hidden />}
            </button>
          )}
          {clips
            // Sounds that only a layer uses belong to that layer, not to the main-sound choices.
            .filter((c) => c.origin !== 'original' && (c.id === a.clipId || !(edit.tracks ?? []).some((tr) => tr.clipId === c.id)))
            .map((c) => (
              <button key={c.id} type="button" className={chip(c.id === a.clipId)} aria-pressed={c.id === a.clipId} onClick={() => ed.selectClip(c.id)}>
                {c.origin === 'mic' ? <Mic size={18} /> : c.origin === 'effect' ? <Wand2 size={18} /> : <FileAudio size={18} />}
                <span className="truncate">{c.origin === 'mic' ? t.record : c.origin === 'effect' ? (lang === 'ar' ? EFFECTS.find((e) => e.id === c.effectId)?.nameAr : EFFECTS.find((e) => e.id === c.effectId)?.nameEn) : c.name}</span>
              </button>
            ))}
        </div>
        {source?.kind === 'video' && <OriginalAudioStatus />}
        <div className="grid grid-cols-2 gap-2">
          <Button size="sm" onClick={() => fileRef.current?.click()}>
            <FileAudio size={16} /> {t.uploadAudio}
          </Button>
          <Button size="sm" onClick={() => videoAudioRef.current?.click()}>
            <Film size={16} /> {t.audioFromVideo}
          </Button>
        </div>
        <input
          ref={fileRef}
          type="file"
          hidden
          accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.opus"
          data-testid="audio-file-input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void importAudio(f);
          }}
        />
        <Button size="sm" onClick={() => layerFileRef.current?.click()} data-testid="audio-layer-add">
          <Layers size={16} /> {t.addAudioLayer}
        </Button>
        <input
          ref={layerFileRef}
          type="file"
          hidden
          accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.opus"
          data-testid="audio-layer-input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void importAudio(f, true);
          }}
        />
        <input
          ref={videoAudioRef}
          type="file"
          hidden
          accept="video/*,.mp4,.mov,.webm,.mkv,.3gp"
          data-testid="video-audio-input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void importAudio(f);
          }}
        />
      </Field>

      <RecorderBox />

      <Field label={t.effects}>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {EFFECTS.map((fx) => (
            <button key={fx.id} type="button" onClick={() => addEffect(fx.id)} className="min-h-12 rounded-2xl bg-mint-soft px-2 text-sm font-bold hover:bg-mint hover:text-on-mint" data-testid={`fx-${fx.id}`}>
              {lang === 'ar' ? fx.nameAr : fx.nameEn}
            </button>
          ))}
        </div>
      </Field>

      <SoundLayerList selected={selected} setSelected={setSelected} />
      <SoundLayerControls selected={selected} setSelected={setSelected} />
    </div>
  );
}
