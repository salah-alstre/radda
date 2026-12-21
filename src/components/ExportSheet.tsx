import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Download, FileImage, FileAudio, Film, HelpCircle, Image as ImageIcon, Layers, Music, Pause, Play, Share2, Sparkles, Trash2, Undo2, VolumeX, Wrench, X } from 'lucide-react';
import { useEditor } from '../state/editor';
import { useI18n } from '../i18n';
import { exportAdvanced, exportAudio, exportM4a, exportMp4, exportPng, exportTransparent, exportWebp, hasTransparency, isStaticSticker, makeBaseName, mixFor, opaqueEdit, renderFrame, videoSettings, webCodecsMp4Supported, WEBP_ANIMATED_LIMIT, WEBP_STATIC_LIMIT, type AdvancedResult, type AudioFormat, type ExportInput, type Mp4Result, type QualityPreset, type Stage, type WebpInfo } from '../lib/export';
import { addRecentExport, getRecentExports, removeRecentExport, restoreRecentExports, subscribeRecentExports } from '../lib/recentExports';
import { selectionDuration } from '../lib/timeline';
import { isSilent } from '../lib/audioMix';
import { canShareFiles, downloadFile, shareFiles } from '../lib/share';
import { AppError, toAppError } from '../lib/errors';
import { Button, ColorField, Modal, Segmented, Toggle, cx } from './ui';
import { AlphaPlayer, type Backdrop } from './AlphaPlayer';
import type { MatteMode } from '../lib/types';
import { encoderStatus, onEncoderStatus, preloadFFmpeg, type EncoderStatus } from '../lib/ffmpeg';
import { SpeakerHelp, StillGuide, VideoGuide } from './Guides';
import { PublishPanel, type PublishSource } from './PublishPanel';
import { editableTexts } from '../lib/publicRep';
import { COMMUNITY_COPY } from '../lib/communityCopy';

type Workflow = 'video' | 'still' | 'png' | 'webp' | 'awebp' | 'audio' | 'transparent';
type Files = { mp4?: File; png?: File; m4a?: File; webp?: File; audio?: File };
const AUDIO_FORMATS: AudioFormat[] = ['m4a', 'opus', 'wav'];
type Phase = 'choose' | 'silent' | 'working' | 'done' | 'error';

const loadPreset = (): QualityPreset => {
  try {
    const v = localStorage.getItem('radda.preset');
    return v === 'fast' || v === 'max' ? v : 'balanced';
  } catch {
    return 'balanced';
  }
};

const fileKey = (f: File) => `${f.name}|${f.size}|${f.lastModified}`;

const fmtSecs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

const fmtKB = (n: number) => `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;

function FileRow({ file, icon, label }: { file: File; icon: React.ReactNode; label: string }) {
  const { t } = useI18n();
  const [msg, setMsg] = useState<string | null>(null);
  const shareable = canShareFiles([file]);
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-3" data-testid={`file-${file.name.split('.').pop()}`}>
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-mint-soft">{icon}</span>
        <div className="min-w-0 flex-1">
          <div className="font-bold">{label}</div>
          <div className="ltr truncate text-xs text-mute">
            {file.name} · {fmtKB(file.size)}
          </div>
        </div>
      </div>
      <div className="flex gap-2">
        <Button variant="primary" className="flex-1" onClick={() => downloadFile(file)} data-testid={`download-${file.name.split('.').pop()}`}>
          <Download size={18} /> {t.download}
        </Button>
        {shareable && (
          <Button
            className="flex-1"
            data-testid={`share-${file.name.split('.').pop()}`}
            onClick={async () => {
              const r = await shareFiles([file]);
              setMsg({ cancelled: t.shareCancelled, opened: t.shareDone, failed: t.shareFailed, busy: t.shareBusy, unavailable: t.shareUnavailable }[r]);
            }}
          >
            <Share2 size={18} /> {t.share}
          </Button>
        )}
      </div>
      {!shareable && <p className="text-xs text-mute">{t.shareUnavailable}</p>}
      {shareable && file.type.startsWith('video/') && (
        <p className="text-xs text-mute" data-testid="share-is-video">
          {t.shareIsVideo}
        </p>
      )}
      {msg && (
        <p className="text-xs text-ink-2" role="status">
          {msg}
        </p>
      )}
    </div>
  );
}

/** Plays/shows the exported file itself, so what is previewed is exactly what was saved. */
function ResultPreview({ file }: { file: File }) {
  const { t } = useI18n();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  if (!url) return null;
  const kind = file.type.split('/')[0];
  return (
    <figure className="flex flex-col items-center gap-2" data-testid="final-preview" data-type={file.type}>
      <figcaption className="self-start text-sm font-bold">{t.finalPreview}</figcaption>
      {kind === 'video' ? (
        <video src={url} controls playsInline loop className="w-full max-w-64 rounded-2xl bg-black" />
      ) : kind === 'image' ? (
        <img src={url} alt="" className="checker w-full max-w-64 rounded-2xl" />
      ) : (
        <audio src={url} controls className="w-full" />
      )}
    </figure>
  );
}

/**
 * The opaque video as it will be encoded (fill applied), drawn from the current frame. For "crop to
 * fill" the whole picture is shown beside it, dimmed, with the kept square outlined.
 */
function OpaquePreview({ input, at }: { input: ExportInput; at: number }) {
  const { t } = useI18n();
  const out = useRef<HTMLCanvasElement>(null);
  const whole = useRef<HTMLCanvasElement>(null);
  const mode = input.edit.matteMode ?? 'color';
  const key = JSON.stringify([mode, input.edit.matte, input.edit.maskVersion, input.edit.transform, input.edit.crop, input.edit.captions.length, at]);
  useEffect(() => {
    let live = true;
    void (async () => {
      const c = out.current;
      if (!c) return;
      const tmp = document.createElement('canvas');
      tmp.width = tmp.height = 256;
      await renderFrame({ ...input, edit: opaqueEdit(input.edit) }, tmp, at, input.edit.matte, undefined, undefined, isStaticSticker(input));
      if (!live) return;
      c.getContext('2d')!.drawImage(tmp, 0, 0);
      const w = whole.current;
      if (mode === 'cover' && w) {
        const fit = document.createElement('canvas');
        fit.width = fit.height = 256;
        await renderFrame({ ...input, edit: { ...input.edit, fit: 'fit' } }, fit, at, null, undefined, undefined, isStaticSticker(input));
        if (!live) return;
        const g = w.getContext('2d')!;
        g.clearRect(0, 0, 256, 256);
        g.globalAlpha = 0.45;
        g.drawImage(fit, 0, 0);
        g.globalAlpha = 1;
        // The kept part: the square shrinks by the ratio between covering and fitting the picture.
        const sw = input.source.width * (input.edit.crop?.w ?? 1);
        const sh = input.source.height * (input.edit.crop?.h ?? 1);
        const side = 256 * (Math.min(sw, sh) / Math.max(sw, sh));
        g.save();
        g.beginPath();
        g.rect((256 - side) / 2, (256 - side) / 2, side, side);
        g.clip();
        g.drawImage(fit, 0, 0);
        g.restore();
        g.setLineDash([6, 4]);
        g.lineWidth = 2;
        g.strokeStyle = '#3ee0a6';
        g.strokeRect((256 - side) / 2 + 1, (256 - side) / 2 + 1, side - 2, side - 2);
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, mode]);
  return (
    <div className="flex flex-wrap items-start justify-center gap-3" data-testid="opaque-preview" data-mode={mode}>
      {mode === 'cover' && (
        <figure className="flex flex-col items-center gap-1">
          <canvas ref={whole} width={256} height={256} className="checker h-32 w-32 rounded-xl" data-testid="cover-outline" />
          <figcaption className="text-[11px] text-mute">{t.fillModeCover}</figcaption>
        </figure>
      )}
      <figure className="flex flex-col items-center gap-1">
        <canvas ref={out} width={256} height={256} className="h-32 w-32 rounded-xl border border-line" data-testid="opaque-canvas" />
        <figcaption className="text-[11px] text-mute">{t.opaquePreview}</figcaption>
      </figure>
    </div>
  );
}

/** Finished transparent sticker: synchronized preview over a chosen backdrop, and its files. */
function TransparentResult({ visual, sound }: { visual: File; sound: File | null }) {
  const { t } = useI18n();
  const [playing, setPlaying] = useState(false);
  const [backdrop, setBackdrop] = useState<Backdrop>('checker');
  return (
    <div className="flex flex-col gap-3" data-testid="transparent-result">
      <figure className="flex flex-col items-center gap-2" data-testid="final-preview" data-type={visual.type}>
        <figcaption className="self-start text-sm font-bold">{t.finalPreview}</figcaption>
        <AlphaPlayer visual={visual} sound={sound} playing={playing} onEnded={() => setPlaying(false)} backdrop={backdrop} className="w-full max-w-64 rounded-2xl border border-line" />
        <div className="flex w-full max-w-64 flex-col gap-2">
          <Button onClick={() => setPlaying((v) => !v)} aria-pressed={playing} data-testid="transparent-play">
            {playing ? <Pause size={18} /> : <Play size={18} />} {playing ? t.stopPlay : sound ? t.playTogether : t.play}
          </Button>
          <Segmented<Backdrop>
            label={t.previewOver}
            value={backdrop}
            onChange={setBackdrop}
            options={[
              { value: 'checker', label: <span data-testid="preview-backdrop-checker">{t.backdropChecker}</span> },
              { value: 'dark', label: <span data-testid="preview-backdrop-dark">{t.backdropDark}</span> },
              { value: 'light', label: <span data-testid="preview-backdrop-light">{t.backdropLight}</span> },
            ]}
          />
        </div>
      </figure>
      <p className="rounded-2xl bg-paper-2 p-3 text-sm" data-testid="transparent-contents">
        {t.transparentContents}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <FileRow file={visual} icon={<Layers size={20} />} label={t.saveTransparent} />
        {sound && <FileRow file={sound} icon={<FileAudio size={20} />} label={t.saveSoundFile} />}
      </div>
    </div>
  );
}

function RecentExports() {
  const { t, lang } = useI18n();
  const list = useSyncExternalStore(subscribeRecentExports, getRecentExports);
  useEffect(() => void restoreRecentExports(), []);
  if (!list.length) return null;
  return (
    <details className="rounded-2xl border border-line bg-surface p-3" data-testid="recent-exports">
      <summary className="flex min-h-10 cursor-pointer items-center justify-between gap-2 font-bold text-ink-2">
        {t.recentExports} <span className="rounded-full bg-paper-2 px-2 text-xs">{list.length}</span>
      </summary>
      <p className="mb-2 text-xs text-mute">{t.recentExportsNote}</p>
      <ul className="flex flex-col gap-2">
        {list.map((r) => (
          <li key={r.id} className="flex flex-col gap-1 rounded-xl bg-paper-2 p-2" data-testid="recent-export">
            <div className="flex justify-between text-sm font-bold">
              <span>
                {r.label}
                {r.restored && <span className="ms-2 text-xs font-normal text-mute" data-testid="recent-restored">· {t.recentRestored}</span>}
              </span>
              <span className="flex items-center gap-1 text-xs font-normal text-mute">
                {new Date(r.at).toLocaleString(lang === 'ar' ? 'ar' : 'en', r.restored ? { dateStyle: 'short', timeStyle: 'short' } : { timeStyle: 'short' })}
                <Button size="sm" variant="ghost" onClick={() => void removeRecentExport(r.id)} aria-label={`${t.recentRemove}: ${r.label}`} data-testid="recent-remove">
                  <Trash2 size={15} />
                </Button>
              </span>
            </div>
            {r.files.map((f) => (
              <div key={f.name} className="flex items-center gap-2">
                <span className="ltr min-w-0 flex-1 truncate text-xs text-ink-2">
                  {f.name} · {fmtKB(f.size)}
                </span>
                <Button size="sm" variant="ghost" onClick={() => downloadFile(f)} aria-label={`${t.download} ${f.name}`} data-testid="recent-download">
                  <Download size={16} />
                </Button>
                {canShareFiles([f]) && (
                  <Button size="sm" variant="ghost" onClick={() => void shareFiles([f])} aria-label={`${t.share} ${f.name}`}>
                    <Share2 size={16} />
                  </Button>
                )}
              </div>
            ))}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function ExportSheet({ open, onClose, onOpenAudio, publishIntent = false }: { open: boolean; onClose: () => void; onOpenAudio: () => void; publishIntent?: boolean }) {
  const ed = useEditor();
  const { t, err, lang } = useI18n();
  const { source } = ed;
  const [workflow, setWorkflow] = useState<Workflow>('video');
  const [audioFormat, setAudioFormat] = useState<AudioFormat>('m4a');
  const [phase, setPhase] = useState<Phase>('choose');
  const [stage, setStage] = useState<Stage>('load');
  const [ratio, setRatio] = useState(0);
  const [files, setFiles] = useState<Files>({});
  const [failure, setFailure] = useState<AppError | null>(null);
  const [adv, setAdv] = useState<AdvancedResult | null>(null);
  const [advBusy, setAdvBusy] = useState(false);
  const [showSpeaker, setShowSpeaker] = useState(false);
  /** The composition shows see-through areas (null while checking). */
  const [clear, setClear] = useState<boolean | null>(null);
  const [withSound, setWithSound] = useState(true);
  /** The fill to return to with "Undo" (the one before the last change in this sheet). */
  const [prevFill, setPrevFill] = useState<MatteMode | null>(null);
  /** A transparent sticker chosen earlier for this project is offered again on the next opening. */
  const lastChoice = useRef<{ src: unknown; wf: Workflow } | null>(null);
  const abort = useRef<AbortController | null>(null);
  // A cancelled job keeps the encoder until it has really stopped: the next run waits for it, and
  // a job that is no longer the current one never touches the sheet.
  const settling = useRef<Promise<unknown> | null>(null);
  const runSeq = useRef(0);
  const [preset, setPresetState] = useState<QualityPreset>(loadPreset);
  const [info, setInfo] = useState<Mp4Result | null>(null);
  const [webpInfo, setWebpInfo] = useState<WebpInfo | null>(null);
  /** The format the shown files were made in (the choice may change while an export runs). */
  const [doneWf, setDoneWf] = useState<Workflow>('video');
  // Community posts are MP4: from a PNG/WebP result, one tap makes the MP4 version.
  const [videoForPublish, setVideoForPublish] = useState(false);
  const [reused, setReused] = useState(false);
  /** Output time of the PNG frame for moving stickers: the playhead when the sheet opened. */
  const [frameAt, setFrameAt] = useState(0);
  const startedAt = useRef(0);
  const [, tick] = useState(0);
  /** Finished exports by settings: exporting again with nothing changed reuses the files (no re-encoding). */
  const done = useRef(new Map<string, { files: Files; info: Mp4Result | null; webp: WebpInfo | null }>());
  const setPreset = (p: QualityPreset) => {
    setPresetState(p);
    try {
      localStorage.setItem('radda.preset', p);
    } catch {
      /* ignore */
    }
  };

  const isStill = source?.kind === 'image';
  const moving = source ? !isStaticSticker({ source, edit: ed.edit }) : false;
  const D = selectionDuration(ed.edit);
  const [encStatus, setEncStatus] = useState<EncoderStatus>(encoderStatus);
  useEffect(() => onEncoderStatus(setEncStatus), []);

  // Start loading the local encoder while the user is still choosing, but only when this export
  // will need it (anything but WebCodecs MP4, PNG and WAV).
  useEffect(() => {
    if (!open || !source) return;
    if (workflow === 'png' || (workflow === 'audio' && audioFormat === 'wav')) return;
    let live = true;
    const vs = videoSettings(ed.settings.lowMemory, preset);
    void webCodecsMp4Supported(vs).then((ok) => {
      if (live && (!ok || !vs.webcodecs || workflow !== 'video')) preloadFFmpeg(ed.settings.lowMemory);
    });
    return () => {
      live = false;
    };
  }, [open, source, preset, workflow, audioFormat, ed.settings.lowMemory]);

  useEffect(() => {
    if (open) {
      setPhase('choose');
      setFiles({});
      setFailure(null);
      setAdv(null);
      setInfo(null);
      setWebpInfo(null);
      setReused(false);
      setWorkflow(lastChoice.current?.src === source && lastChoice.current.wf === 'transparent' ? 'transparent' : 'video');
      setPrevFill(null);
      ed.player.pause();
      const at = Math.round(ed.player.time * 100) / 100;
      setFrameAt(at);
      setClear(null);
      if (source) void hasTransparency(input(), at).then(setClear, () => setClear(false));
    } else {
      // Closed (any way: button, Escape, backdrop): stop the job and forget its late result, and
      // unmount the result preview so its object URL is released now (files stay cached).
      abort.current?.abort();
      runSeq.current++;
      setPhase('choose');
      setFiles({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // A format that does not apply to this sticker falls back to the MP4.
  useEffect(() => {
    if ((workflow === 'still' && !isStill) || (workflow === 'awebp' && !moving)) setWorkflow('video');
  }, [workflow, isStill, moving]);
  const chooseWorkflow = (w: Workflow) => {
    setWorkflow(w);
    lastChoice.current = { src: source, wf: w };
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const silentMix = useMemo(() => (open && source ? isSilent(mixFor(ed)) : false), [open, source, ed.clips, ed.edit.audio, ed.edit.tracks, ed.edit.trim]);
  const setFill = (m: MatteMode) => {
    const cur = ed.edit.matteMode ?? 'color';
    if (m === cur) return;
    setPrevFill(cur);
    ed.setEdit((e) => ({ ...e, matteMode: m }), 'matte-mode');
  };

  // Prepared files belong to this export; drop them when the sheet closes.
  const close = () => {
    abort.current?.abort();
    runSeq.current++;
    onClose();
  };

  const input = () => ({
    source: source!,
    edit: ed.edit,
    mask: ed.maskRef.current,
    clip: ed.clip,
    clips: ed.clips,
    lowMemory: ed.settings.lowMemory,
    baseName: makeBaseName(ed.name || ''),
  });

  useEffect(() => {
    if (phase !== 'working' && !advBusy) return;
    const id = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(id);
  }, [phase, advBusy]);

  const exportKey = () =>
    JSON.stringify({
      w: workflow,
      af: workflow === 'audio' ? audioFormat : null,
      at: workflow === 'png' && moving ? frameAt : null,
      ws: workflow === 'transparent' ? withSound : null,
      preset: workflow === 'video' || workflow === 'still' ? preset : null,
      low: ed.settings.lowMemory,
      edit: ed.edit,
      clip: ed.clip ? [ed.clip.id, ed.clip.pcm.data.length, ed.clip.pcm.start ?? 0, ed.clip.pcm.sampleRate] : null,
      clips: ed.clips.map((c) => [c.id, c.pcm.data.length, c.pcm.start ?? 0]),
      src: source ? [source.name, source.file.size, source.width, source.height, source.duration] : null,
      mask: ed.edit.maskVersion,
    });

  const onProgress = (s: Stage, r: number) => {
    setStage(s);
    setRatio(r);
  };

  // What a publication would use: the MP4 just made (nothing is sent unless the visitor confirms).
  const publishSource: PublishSource | null = (() => {
    if (phase !== 'done' || !source) return null;
    const alpha = doneWf === 'transparent' && files.webp ? { visual: files.webp, sound: files.audio ?? null } : null;
    if (!files.mp4 && !alpha) return null;
    const dur = selectionDuration(ed.edit);
    const editable = editableTexts(ed.edit, dur);
    return {
      mp4: alpha ? null : files.mp4!,
      alpha,
      durationMs: Math.round(dur * 1000),
      hasSound: !isSilent(mixFor(ed)),
      parentPublicId: ed.edit.remixOf ?? null,
      // Editable text needs the clean MP4 base; transparent posts are published as rendered.
      editable: alpha ? null : editable,
      flattenedText: (alpha ? !!editable : !editable) && ed.edit.captions.some((c) => !c.hidden && (!c.kind || c.kind === 'text')),
      renderBase: async (without, signal) => (await exportMp4({ ...input(), preset, edit: { ...ed.edit, captions: ed.edit.captions.filter((c) => !without.has(c.id)) } }, () => {}, signal)).file,
    };
  })();

  useEffect(() => {
    if (!videoForPublish || workflow !== 'video') return;
    setVideoForPublish(false);
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoForPublish, workflow]);

  const formatLabel: Record<Workflow, string> = { video: t.workflowVideo, still: t.workflowStill, png: t.formatPng, webp: t.formatWebp, awebp: t.formatAwebp, audio: t.formatAudio, transparent: t.workflowTransparent };
  const needsSound = workflow === 'video' || workflow === 'still' || workflow === 'audio' || (workflow === 'transparent' && withSound);

  const run = async (skipSilentCheck = false) => {
    if (!source || (needsSound && !ed.originalReady)) return;
    if (needsSound && workflow !== 'transparent' && !skipSilentCheck && isSilent(mixFor(ed))) {
      setPhase('silent');
      return;
    }
    if (phase === 'working') return; // one job at a time
    const id = ++runSeq.current;
    const live = () => id === runSeq.current;
    const key = exportKey();
    const wf = workflow;
    const prev = done.current.get(key);
    if (prev) {
      setDoneWf(wf);
      setFiles(prev.files);
      setInfo(prev.info);
      setWebpInfo(prev.webp);
      setReused(true);
      setPhase('done');
      addRecentExport(formatLabel[wf], Object.values(prev.files) as File[]);
      return;
    }
    setReused(false);
    setPhase('working');
    setFailure(null);
    setStage('load');
    setRatio(0);
    startedAt.current = performance.now();
    const ctrl = new AbortController();
    if (settling.current) await settling.current.catch(() => undefined); // a cancelled job still stopping
    if (!live()) return;
    abort.current = ctrl;
    let finished!: () => void;
    settling.current = new Promise<void>((r) => (finished = r));
    const onProgress = (st: Stage, r: number) => {
      if (live()) {
        setStage(st);
        setRatio(r);
      }
    };
    try {
      const inp = { ...input(), preset };
      let out: Files = {};
      let res: Mp4Result | null = null;
      let wi: WebpInfo | null = null;
      if (wf === 'video') {
        res = await exportMp4(inp, onProgress, ctrl.signal);
        out = { mp4: res.file };
      } else if (wf === 'still') {
        const png = await exportPng(inp);
        const m4a = await exportM4a(inp, onProgress, ctrl.signal);
        if (live()) setFiles({ png, m4a });
        res = await exportMp4(inp, onProgress, ctrl.signal);
        out = { png, m4a, mp4: res.file };
      } else if (wf === 'png') {
        onProgress('frames', 0.5);
        out = { png: await exportPng(inp, moving ? frameAt : undefined) };
      } else if (wf === 'transparent') {
        const r = await exportTransparent(inp, withSound && !isSilent(mixFor(ed)), onProgress, ctrl.signal);
        out = r.sound ? { webp: r.visual, audio: r.sound } : { webp: r.visual };
        wi = r.info;
      } else if (wf === 'webp' || wf === 'awebp') {
        const r = await exportWebp(inp, wf === 'awebp', onProgress, ctrl.signal);
        out = { webp: r.file };
        wi = r.info;
      } else {
        out = { audio: await exportAudio(inp, audioFormat, onProgress, ctrl.signal) };
      }
      done.current.set(key, { files: out, info: res, webp: wi });
      addRecentExport(formatLabel[wf], Object.values(out) as File[]);
      if (!live()) return;
      setFiles(out);
      setDoneWf(wf);
      setInfo(res);
      setWebpInfo(wi);
      setPhase('done');
    } catch (e) {
      if (!live()) return;
      const ae = toAppError(e, 'encoder-failed');
      setFailure(ae);
      setPhase('error');
    } finally {
      if (abort.current === ctrl) abort.current = null;
      finished();
      if (settling.current && live()) settling.current = null;
    }
  };

  const runAdvanced = async () => {
    if (!source || !ed.originalReady) return;
    setAdvBusy(true);
    setFailure(null);
    setStage('load');
    setRatio(0);
    startedAt.current = performance.now();
    const ctrl = new AbortController();
    abort.current = ctrl;
    try {
      const r = await exportAdvanced(input(), onProgress, ctrl.signal);
      setAdv(r);
      addRecentExport(t.advanced, [r.webp, r.opus, r.tray]);
    } catch (e) {
      setFailure(toAppError(e, 'encoder-failed'));
    } finally {
      setAdvBusy(false);
      abort.current = null;
    }
  };

  const stageLabel: Record<Stage, string> = { load: t.stageLoad, audio: t.stageAudio, frames: t.stageFrames, encode: t.stageEncode, finish: t.stageFinish };
  const stageIndex = ['load', 'audio', 'frames', 'encode', 'finish'].indexOf(stage);

  const card = (w: Workflow, icon: React.ReactNode, title: string, desc: string) => (
    <button
      key={w}
      type="button"
      role="radio"
      aria-checked={workflow === w}
      onClick={() => chooseWorkflow(w)}
      data-testid={`workflow-${w}`}
      className={cx('flex items-start gap-3 rounded-2xl border-2 p-3 text-start transition-colors', workflow === w ? 'border-mint-2 bg-mint-soft' : 'border-line bg-surface')}
    >
      <span className="mt-0.5">{icon}</span>
      <span className="flex flex-col">
        <span className="flex flex-wrap items-center gap-2 font-extrabold">
          {title}
          {w === 'transparent' && <span className="rounded-full bg-mint-2/20 px-2 py-0.5 text-[11px] font-bold text-mint-2">{t.transparentBadge}</span>}
        </span>
        <span className="text-sm text-ink-2">{desc}</span>
      </span>
    </button>
  );

  // What the chosen format will contain. Sizes before encoding are labelled as estimates; only
  // the uncompressed WAV size is exact.
  const vs = videoSettings(ed.settings.lowMemory, preset);
  const secs = `${D.toFixed(2)} s`;
  const transparent = t.specTransparent;
  const fill = ed.edit.matteMode ?? 'color';
  const matteLine = clear && fill === 'blur' ? t.specFillBlur : clear && fill === 'cover' ? t.specFillCover : t.specMatte.replace('{color}', ed.edit.matte);
  const spec: [string, string][] =
    workflow === 'transparent'
      ? [
          [t.specResolution, `WebP 512×512 · ${transparent}`],
          ...(moving ? ([[t.specFps, ed.settings.lowMemory ? '10 fps' : '15 fps (≥ 8)'], [t.specDuration, secs]] as [string, string][]) : []),
          [t.specLimit, fmtKB(moving ? WEBP_ANIMATED_LIMIT : WEBP_STATIC_LIMIT)],
          [t.specAudio, withSound && !silentMix ? 'M4A · AAC · mono · 96 kb/s' : t.specNoAudio],
        ]
      : workflow === 'video'
      ? [
          [t.specResolution, `${vs.size}×${vs.size} · H.264`],
          [t.specFps, `${vs.fps} fps`],
          [t.specDuration, secs],
          [t.specAudio, 'AAC · mono · 128 kb/s'],
          [t.specSize, t.sizeByEncoder],
          ['', matteLine],
        ]
      : workflow === 'still'
        ? [
            [t.specResolution, `PNG 512×512 · ${transparent}`],
            [t.specAudio, 'M4A · AAC · mono · 96 kb/s'],
            [t.specDuration, secs],
            [t.specSizeEst, `M4A ≈ ${fmtKB((D * 96000) / 8)}`],
          ]
        : workflow === 'png'
          ? [
              [t.specResolution, `512×512 · ${transparent}`],
              [t.specFrame, moving ? t.atPlayhead.replace('{t}', frameAt.toFixed(2)) : t.stillFrame],
              [t.specAudio, t.specNoAudio],
            ]
          : workflow === 'webp' || workflow === 'awebp'
            ? [
                [t.specResolution, `512×512 · ${transparent}`],
                ...(workflow === 'awebp' ? ([[t.specFps, ed.settings.lowMemory ? '10 fps' : '15 fps (≥ 8)'], [t.specDuration, secs]] as [string, string][]) : []),
                [t.specLimit, fmtKB(workflow === 'awebp' ? WEBP_ANIMATED_LIMIT : WEBP_STATIC_LIMIT)],
                [t.specAudio, t.specNoAudio],
              ]
            : [
                [t.specAudio, audioFormat === 'm4a' ? 'AAC · mono · 96 kb/s' : audioFormat === 'opus' ? 'Opus · mono · ≤ 32 kb/s · loudness normalised' : 'PCM 16-bit · mono · 48 kHz'],
                [t.specDuration, secs],
                audioFormat === 'wav' ? [t.specSize, fmtKB(44 + Math.round(D * 48000) * 2)] : [t.specSizeEst, `≈ ${fmtKB((D * (audioFormat === 'm4a' ? 96000 : 32000)) / 8)}`],
              ];

  // Overall progress from real stage ratios. Rendering/encoding frames dominates, so ETA is only
  // shown once that stage has measurable progress (no invented numbers).
  const overall = (stageIndex + (stage === 'frames' || stage === 'encode' ? ratio : stage === 'finish' ? ratio : 0)) / 5;
  const elapsedMs = startedAt.current ? performance.now() - startedAt.current : 0;
  const etaMs = (stage === 'frames' || stage === 'encode') && ratio > 0.1 && overall > 0.2 ? (elapsedMs * (1 - overall)) / overall : null;

  const progressBlock = (
    <div className="flex flex-col gap-3" role="status" aria-live="polite" data-testid="export-progress">
      <div className="flex items-center justify-between text-sm font-bold">
        <span>{stageLabel[stage]}</span>
        <span className="ltr tabular text-mute">{stage === 'frames' || stage === 'encode' ? `${Math.round(ratio * 100)}%` : `${stageIndex + 1}/5`}</span>
      </div>
      <div className="h-3 overflow-hidden rounded-full bg-paper-2">
        <div className="h-full rounded-full bg-mint-2 transition-[width] duration-200" style={{ width: `${Math.round(overall * 100)}%` }} />
      </div>
      <div className="ltr flex justify-between text-xs text-mute tabular" data-testid="export-timing">
        <span>
          {t.elapsed} {fmtSecs(elapsedMs)}
        </span>
        {etaMs !== null && (
          <span>
            {t.eta} {fmtSecs(etaMs)}
          </span>
        )}
      </div>
      <Button variant="danger" onClick={() => abort.current?.abort()} data-testid="export-cancel">
        <X size={18} /> {t.cancel}
      </Button>
    </div>
  );

  const mainFile = files.mp4 && doneWf === 'video' ? files.mp4 : (files.webp ?? files.audio ?? (doneWf === 'png' ? files.png : files.mp4));

  return (
    <Modal open={open} onClose={close} title={t.exportTitle} closeLabel={t.close} wide step={phase} testid="export-dialog">
      <div className="flex flex-col gap-5" data-testid="export-sheet">
        {phase === 'choose' && (
          <>
            {clear && (
              <div className="flex flex-col gap-1 rounded-2xl border-2 border-mint-2/50 bg-mint-soft/40 p-3 text-sm" role="note" data-testid="transparent-offer">
                <span className="flex items-center gap-2 font-extrabold">
                  <Layers size={18} /> {t.transparentOfferTitle}
                </span>
                <span className="text-ink-2">{t.transparentOffer}</span>
              </div>
            )}
            <div role="radiogroup" aria-label={t.exportTitle} className="grid gap-2 sm:grid-cols-2">
              {clear && card('transparent', <Layers size={22} />, t.workflowTransparent, t.workflowTransparentDesc)}
              {card('video', <Film size={22} />, t.workflowVideo, t.workflowVideoDesc)}
              {isStill && card('still', <FileImage size={22} />, t.workflowStill, t.workflowStillDesc)}
              {card('png', <ImageIcon size={22} />, t.formatPng, t.formatPngDesc)}
              {card('webp', <FileImage size={22} />, t.formatWebp, t.formatWebpDesc)}
              {moving && card('awebp', <Sparkles size={22} />, t.formatAwebp, t.formatAwebpDesc)}
              {card('audio', <Music size={22} />, t.formatAudio, t.formatAudioDesc)}
            </div>
            {workflow === 'audio' && (
              <div className="flex flex-col gap-2">
                <span className="text-sm font-bold">{t.audioFormat}</span>
                <Segmented<AudioFormat> label={t.audioFormat} value={audioFormat} onChange={setAudioFormat} options={AUDIO_FORMATS.map((f) => ({ value: f, label: <span data-testid={`audio-format-${f}`}>{f.toUpperCase()}</span> }))} />
              </div>
            )}
            {workflow === 'transparent' &&
              (silentMix ? (
                <p className="text-sm text-mute" data-testid="transparent-silent">
                  {t.transparentNoSound}
                </p>
              ) : (
                <Toggle label={t.transparentSound} hint={t.transparentSoundHint} checked={withSound} onChange={setWithSound} />
              ))}
            {clear && (workflow === 'video' || workflow === 'still') && (
              <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-3" data-testid="video-fill">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold">{t.videoFill}</span>
                  {prevFill && (
                    <Button size="sm" variant="ghost" onClick={() => setFill(prevFill)} data-testid="fill-undo">
                      <Undo2 size={16} /> {t.undoFill}
                    </Button>
                  )}
                </div>
                <p className="text-xs text-mute">{t.videoFillNote}</p>
                <Segmented<MatteMode>
                  label={t.videoFill}
                  value={fill}
                  onChange={setFill}
                  options={[
                    { value: 'color', label: <span data-testid="fill-color">{t.fillModeColor}</span> },
                    { value: 'blur', label: <span data-testid="fill-blur">{t.fillModeBlur}</span> },
                    { value: 'cover', label: <span data-testid="fill-cover">{t.fillModeCover}</span> },
                  ]}
                />
                {fill !== 'blur' && <ColorField label={t.matte} value={ed.edit.matte} onChange={(v) => ed.setEdit((e) => ({ ...e, matte: v }), 'matte')} />}
                <p className="text-xs text-ink-2">{fill === 'color' ? t.fillColorNote : fill === 'blur' ? t.fillBlurNote : t.fillCoverNote}</p>
                {source && <OpaquePreview input={input()} at={moving ? frameAt : 0} />}
              </div>
            )}
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-2xl bg-paper-2 p-3 text-sm" data-testid="export-spec">
              <dt className="col-span-2 mb-1 font-bold">{t.specTitle}</dt>
              {spec.map(([k, v], i) =>
                k ? (
                  <div key={i} className="contents">
                    <dt className="text-mute">{k}</dt>
                    <dd className="ltr text-end tabular">{v}</dd>
                  </div>
                ) : (
                  <dd key={i} className="col-span-2 flex items-center gap-2 text-xs text-ink-2">
                    <span className="h-4 w-4 shrink-0 rounded border border-line" style={{ background: ed.edit.matte }} aria-hidden />
                    {v}
                  </dd>
                ),
              )}
            </dl>
            {(workflow === 'video' || workflow === 'still') && (
              <div className="flex flex-col gap-2">
                <span className="text-sm font-bold">{t.quality}</span>
                <Segmented<QualityPreset>
                  label={t.quality}
                  value={preset}
                  onChange={setPreset}
                  options={[
                    { value: 'fast', label: <span data-testid="preset-fast">{t.presetFast}</span> },
                    { value: 'balanced', label: <span data-testid="preset-balanced">{t.presetBalanced}</span> },
                    { value: 'max', label: <span data-testid="preset-max">{t.presetMax}</span> },
                  ]}
                />
                <p className="text-xs text-mute">{preset === 'fast' ? t.presetFastDesc : preset === 'max' ? t.presetMaxDesc : t.presetBalancedDesc}</p>
              </div>
            )}
            <Toggle label={t.lowMemory} hint={t.lowMemoryDesc} checked={ed.settings.lowMemory} onChange={(v) => ed.setSettings({ lowMemory: v })} />
            {needsSound && !ed.originalReady && (
              <div className="flex flex-col gap-2 rounded-2xl border-2 border-warn/40 bg-warn/5 p-3 text-sm" role="status" data-testid="export-audio-blocker">
                <span className="font-bold">{ed.originalStatus === 'pending' ? t.waitAudio : t.audioMissingExport}</span>
                {ed.originalStatus !== 'pending' && (
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => ed.retryOriginal()}>
                      {t.retry}
                    </Button>
                    <Button size="sm" onClick={() => ed.selectClip(null)}>
                      {t.noAudio}
                    </Button>
                  </div>
                )}
              </div>
            )}
            <Button variant="primary" size="lg" onClick={() => run()} disabled={needsSound && !ed.originalReady} data-testid="export-run">
              {t.prepare}
            </Button>
            {encStatus === 'ready' && (
              <p className="text-xs text-mute" data-testid="encoder-ready">
                {t.encoderReady}
              </p>
            )}
            <p className="text-xs text-mute">{t.privacyBody}</p>
          </>
        )}

        {phase === 'silent' && (
          <div className="flex flex-col gap-3 rounded-2xl border-2 border-warn/40 bg-warn/5 p-4" role="alertdialog" aria-label={t.silentWarnTitle} data-testid="silent-warning">
            <div className="flex items-center gap-2 font-extrabold">
              <VolumeX size={20} /> {t.silentWarnTitle}
            </div>
            <p>{t.silentWarn}</p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                onClick={() => {
                  onClose();
                  onOpenAudio();
                }}
              >
                {t.addSound}
              </Button>
              <Button onClick={() => run(true)} data-testid="export-anyway">
                {t.exportAnyway}
              </Button>
            </div>
          </div>
        )}

        {phase === 'working' && progressBlock}

        {phase === 'error' && failure && (
          <div className="flex flex-col gap-3" role="alert" data-testid="export-error">
            <p className="rounded-2xl bg-danger/10 p-3 font-medium text-danger">{err(failure.code)}</p>
            <div className="flex gap-2">
              <Button variant="primary" onClick={() => run(true)} data-testid="export-retry">
                {t.retry}
              </Button>
              <Button onClick={() => setPhase('choose')}>{t.close}</Button>
            </div>
          </div>
        )}

        {phase === 'done' && (
          <div className="flex flex-col gap-5" data-testid="export-done" data-workflow={doneWf}>
            <p className="text-sm text-ink-2">{t.exportedNote}</p>
            {reused && (
              <p className="rounded-2xl bg-mint-soft p-3 text-sm" data-testid="export-reused">
                {t.reused}
              </p>
            )}
            {doneWf === 'transparent' && files.webp ? <TransparentResult visual={files.webp} sound={files.audio ?? null} /> : mainFile && <ResultPreview file={mainFile} />}
            {doneWf === 'video' && files.mp4 && <FileRow file={files.mp4} icon={<Film size={20} />} label={t.saveVideo} />}
            {doneWf === 'still' && (
              <div className="grid gap-2 sm:grid-cols-2">
                {files.png && <FileRow file={files.png} icon={<FileImage size={20} />} label={t.savePhoto} />}
                {files.m4a && <FileRow file={files.m4a} icon={<FileAudio size={20} />} label={t.saveAudio} />}
              </div>
            )}
            {doneWf === 'png' && files.png && <FileRow file={files.png} icon={<ImageIcon size={20} />} label={t.savePhoto} />}
            {(doneWf === 'webp' || doneWf === 'awebp') && files.webp && <FileRow file={files.webp} icon={<FileImage size={20} />} label={t.saveWebp} />}
            {doneWf === 'audio' && files.audio && <FileRow file={files.audio} icon={<FileAudio size={20} />} label={t.saveAudio} />}
            {webpInfo && (
              <p className="ltr text-xs text-ink-2" data-testid="webp-info" data-bytes={webpInfo.bytes} data-frames={webpInfo.frames} data-fps={webpInfo.fps}>
                {webpInfo.width}×{webpInfo.height} · {webpInfo.animated ? `${webpInfo.frames} frames · ${webpInfo.fps} fps · ${(webpInfo.totalMs / 1000).toFixed(2)} s · ` : ''}q {webpInfo.quality} · {fmtKB(webpInfo.bytes)} / {fmtKB(webpInfo.limit)} ({webpInfo.bytes <= webpInfo.limit ? t.withinLimit : t.overLimit})
              </p>
            )}
            {doneWf === 'still' ? <StillGuide /> : doneWf === 'video' ? <VideoGuide /> : doneWf === 'transparent' ? null : <p className="rounded-2xl bg-paper-2 p-3 text-sm">{doneWf === 'audio' ? t.saveHintAudio : t.saveHintImage}</p>}
            {doneWf === 'still' && files.mp4 && (
              <div className="flex flex-col gap-3">
                <FileRow file={files.mp4} icon={<Film size={20} />} label={t.saveVideo} />
                <VideoGuide />
              </div>
            )}
            {needsSound && (
              <Button variant="ghost" onClick={() => setShowSpeaker((v) => !v)} aria-expanded={showSpeaker} data-testid="no-speaker">
                <HelpCircle size={18} /> {t.noSpeaker}
              </Button>
            )}
            {showSpeaker && <SpeakerHelp />}
            {info && (
              <p className="ltr text-[11px] text-mute" data-testid="export-info" data-engine={info.engine} data-frames={info.frames} data-timings={JSON.stringify(info.timings)}>
                {t.exportInfo}: {info.engine} · frames: {info.frames} · {info.size}×{info.size} · {info.fps} fps · {fmtKB(info.file.size)} · {fmtSecs(info.ms)} (load {info.timings.load} / frames {info.timings.render} / encode {info.timings.encode} ms)
              </p>
            )}
            {!files.mp4 && doneWf !== 'audio' && doneWf !== 'transparent' && (
              <div className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-3 text-sm" data-testid="publish-needs-video">
                <p>{COMMUNITY_COPY[lang].publishNeedsVideo}</p>
                <Button
                  onClick={() => {
                    setVideoForPublish(true);
                    setWorkflow('video');
                  }}
                  data-testid="publish-make-video"
                >
                  <Film size={18} /> {COMMUNITY_COPY[lang].publishMakeVideo}
                </Button>
              </div>
            )}
            {publishSource && <PublishPanel key={fileKey(publishSource.mp4 ?? publishSource.alpha!.visual)} src={publishSource} startPublic={publishIntent} onContinue={onClose} />}
            <Button variant="ghost" onClick={() => setPhase('choose')} data-testid="export-another">
              {t.exportAnother}
            </Button>
          </div>
        )}

        {(phase === 'choose' || phase === 'done') && (
          <details className="rounded-2xl border border-line bg-surface p-3" data-testid="advanced">
            <summary className="flex min-h-10 cursor-pointer items-center gap-2 font-bold text-ink-2">
              <Wrench size={16} /> {t.advanced}
            </summary>
            <div className="mt-3 flex flex-col gap-3">
              <p className="text-sm text-mute">{t.advancedDesc}</p>
              <p className="text-xs text-mute">{t.packNote}</p>
              {advBusy ? (
                progressBlock
              ) : (
                <Button onClick={runAdvanced} disabled={!ed.originalReady} data-testid="advanced-run">
                  {t.makeAdvanced}
                </Button>
              )}
              {failure && <p className="text-sm text-danger">{err(failure.code)}</p>}
              {adv && (
                <div className="flex flex-col gap-2" data-testid="advanced-done">
                  <FileRow file={adv.webp} icon={<FileImage size={20} />} label={t.saveWebp} />
                  <FileRow file={adv.opus} icon={<FileAudio size={20} />} label={t.saveOpus} />
                  <FileRow file={adv.tray} icon={<ImageIcon size={20} />} label={t.saveTray} />
                  <pre className="ltr overflow-x-auto rounded-xl bg-paper-2 p-2 text-[11px]" data-testid="advanced-report">
                    {JSON.stringify(adv.report, null, 1)}
                  </pre>
                </div>
              )}
            </div>
          </details>
        )}
        <RecentExports />
      </div>
    </Modal>
  );
}
