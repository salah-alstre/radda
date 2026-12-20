import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { type AudioClip, type AudioTrack, type Caption, type EditState, defaultEdit, defaultTransform, SAMPLE_RATE } from '../lib/types';
import { classify, limitsFor, loadVisual, type LoadedSource } from '../lib/media';
import { audioWindow, decodeAudioFile, extractAudio, windowCovers, type AudioDiagnostics, type ExtractStage } from '../lib/audioExtract';
import { clampTrim, defaultTrim, linkAudio, selectionDuration, sourceAxisLength } from '../lib/timeline';
import { AppError, toAppError } from '../lib/errors';
import { makeExampleSource, EXAMPLE_CUE } from '../lib/example';
import { effectPcm } from '../lib/effects';
import { pendingProcessing, renderProjectMix } from '../lib/audioMix';
import { processInWorker } from '../lib/dspWorker';
import { createScratch, drawComposition, prepareAssets } from '../lib/compose';
import * as store from '../lib/storage';
import { preloadFFmpeg } from '../lib/ffmpeg';
import { Player } from './player';

interface Snapshot {
  edit: EditState;
  mask: HTMLCanvasElement | null;
}

/** State of a video's own sound: not applicable, being extracted, ready, no audio track, codec not decodable, other failure. */
export type OriginalStatus = 'na' | 'pending' | 'ok' | 'none' | 'unsupported' | 'failed';
export interface AudioProgress {
  stage: ExtractStage;
  ratio: number;
  startedAt: number;
}

export interface Settings {
  lowMemory: boolean;
}

function loadSettings(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem('radda.settings') || '{}');
    const weak = ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 2;
    return { lowMemory: typeof s.lowMemory === 'boolean' ? s.lowMemory : weak };
  } catch {
    return { lowMemory: false };
  }
}

function cloneCanvas(c: HTMLCanvasElement | null): HTMLCanvasElement | null {
  if (!c) return null;
  const n = document.createElement('canvas');
  n.width = c.width;
  n.height = c.height;
  n.getContext('2d')!.drawImage(c, 0, 0);
  return n;
}

const uid = () => store.newId();

function useEditorState() {
  const [source, setSource] = useState<LoadedSource | null>(null);
  const [edit, setEditRaw] = useState<EditState>(defaultEdit);
  const [clips, setClips] = useState<AudioClip[]>([]);
  const [originalStatus, setOriginalStatus] = useState<OriginalStatus>('na');
  const [audioProgress, setAudioProgress] = useState<AudioProgress | null>(null);
  const [audioDiag, setAudioDiag] = useState<AudioDiagnostics | null>(null);
  const [audioError, setAudioError] = useState<AppError | null>(null);
  const extractCtl = useRef<AbortController | null>(null);
  const extractSeq = useRef(0);
  /** Once the user picks a sound themselves, a late-arriving original never replaces it. */
  const userChoseAudio = useRef(false);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [settings, setSettingsState] = useState<Settings>(loadSettings);
  const [histLen, setHistLen] = useState({ past: 0, future: 0 });
  const [pendingVideo, setPendingVideo] = useState<{ file: File | Blob; name: string } | null>(null);

  const maskRef = useRef<HTMLCanvasElement | null>(null);
  const past = useRef<Snapshot[]>([]);
  const future = useRef<Snapshot[]>([]);
  const coalesce = useRef<{ key: string; at: number } | null>(null);
  const editRef = useRef(edit);
  editRef.current = edit;
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const player = useMemo(() => new Player(), []);
  if (typeof location !== 'undefined' && location.search.includes('debug')) (window as unknown as { __raddaPlayer: Player }).__raddaPlayer = player;

  const setSettings = useCallback((s: Partial<Settings>) => {
    setSettingsState((prev) => {
      const next = { ...prev, ...s };
      try {
        localStorage.setItem('radda.settings', JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const syncHist = () => setHistLen({ past: past.current.length, future: future.current.length });

  /** Push an undo point (coalescing rapid changes with the same key, e.g. slider drags). */
  const pushHistory = useCallback((key?: string, maskToo = false) => {
    const now = performance.now();
    if (key && coalesce.current && coalesce.current.key === key && now - coalesce.current.at < 800) {
      coalesce.current.at = now;
      return;
    }
    coalesce.current = key ? { key, at: now } : null;
    const prevMask = past.current.length ? past.current[past.current.length - 1].mask : null;
    past.current.push({ edit: editRef.current, mask: maskToo ? cloneCanvas(maskRef.current) : (prevMask ?? cloneCanvas(maskRef.current)) });
    if (past.current.length > 60) past.current.shift();
    future.current = [];
    syncHist();
  }, []);

  const setEdit = useCallback(
    (fn: (e: EditState) => EditState, key?: string) => {
      pushHistory(key);
      setEditRaw((e) => fn(e));
      setDirty(true);
    },
    [pushHistory],
  );

  const restore = (snap: Snapshot) => {
    const cur = maskRef.current;
    if (snap.mask) {
      if (!cur || cur.width !== snap.mask.width) maskRef.current = cloneCanvas(snap.mask);
      else {
        const ctx = cur.getContext('2d')!;
        ctx.globalCompositeOperation = 'copy';
        ctx.drawImage(snap.mask, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
      }
    } else maskRef.current = null;
    setEditRaw({ ...snap.edit, maskVersion: editRef.current.maskVersion + 1 });
  };

  const undo = useCallback(() => {
    const snap = past.current.pop();
    if (!snap) return;
    future.current.push({ edit: editRef.current, mask: cloneCanvas(maskRef.current) });
    coalesce.current = null;
    restore(snap);
    setDirty(true);
    syncHist();
  }, []);

  const redo = useCallback(() => {
    const snap = future.current.pop();
    if (!snap) return;
    past.current.push({ edit: editRef.current, mask: cloneCanvas(maskRef.current) });
    coalesce.current = null;
    restore(snap);
    setDirty(true);
    syncHist();
  }, []);

  const resetHistory = useCallback(() => {
    past.current = [];
    future.current = [];
    coalesce.current = null;
    syncHist();
  }, []);

  // The video's own sound always has the id 'original', even before its extraction has finished.
  const isOriginal = (id: string | null, list: AudioClip[]) => id === 'original' || (!!id && list.find((c) => c.id === id)?.origin === 'original');

  /**
   * Change the selection. Typing and arrow keys coalesce into one undo step ('trim'); a finished
   * timeline drag passes `undoKey` null so each drag is exactly one undo step.
   */
  const setTrim = useCallback(
    (req: { start: number; end: number }, moved: 'start' | 'end' | 'both', undoKey: string | null = 'trim') => {
      const src = sourceRef.current;
      if (!src) return;
      setEdit((e) => {
        const trim = clampTrim(req, sourceAxisLength(src.kind, src.duration, e.cap), e.cap, moved, src.kind);
        return { ...e, trim, audio: linkAudio(e.audio, trim.start, isOriginal(e.audio.clipId, clipsRef.current)) };
      }, undoKey ?? undefined);
    },
    [setEdit],
  );
  const clipsRef = useRef(clips);
  clipsRef.current = clips;

  const setCap = useCallback(
    (cap: number) => {
      const src = sourceRef.current;
      setEdit((e) => {
        const c = Math.max(1, Math.min(10, Math.round(cap * 10) / 10));
        if (!src) return { ...e, cap: c };
        const trim = clampTrim(e.trim, sourceAxisLength(src.kind, src.duration, c), c, 'end', src.kind);
        return { ...e, cap: c, trim, audio: linkAudio(e.audio, trim.start, isOriginal(e.audio.clipId, clipsRef.current)) };
      }, 'cap');
    },
    [setEdit],
  );

  /** Select a clip. Only the selected clip is ever mixed, so replacing audio removes the old track. */
  const selectClip = useCallback(
    (id: string | null) => {
      userChoseAudio.current = true;
      setEdit((e) => {
        const clip = clipsRef.current.find((c) => c.id === id);
        const orig = clip?.origin === 'original';
        const audio = { ...e.audio, clipId: id, loop: false, linked: orig ? true : e.audio.linked, start: orig ? e.trim.start : 0, offset: 0, end: undefined, speed: orig ? 1 : e.audio.speed };
        return { ...e, audio };
      });
    },
    [setEdit],
  );

  /**
   * Add a decoded clip. By default it becomes the main sound; with `asLayer` it is added as an extra
   * sound layer at `offset`. Clips no layer uses any more are dropped (one per origin) to bound memory.
   */
  const addClip = useCallback(
    (clip: AudioClip, opts: { select?: boolean; offset?: number; asLayer?: boolean } = {}) => {
      const e0 = editRef.current;
      const asMain = opts.select !== false && !opts.asLayer;
      const used = new Set([...(asMain ? [] : [e0.audio.clipId]), ...(e0.tracks ?? []).map((t) => t.clipId)]);
      setClips((list) => [...list.filter((c) => c.origin === 'original' || c.origin !== clip.origin || used.has(c.id) || c.origin === 'effect'), clip]);
      if (opts.asLayer) {
        const id = uid();
        setEdit((e) => ({
          ...e,
          tracks: [...(e.tracks ?? []), { id, clipId: clip.id, start: 0, offset: opts.offset ?? 0, volume: 1, fadeIn: 0, fadeOut: 0, loop: false, linked: false }],
        }));
        return id;
      }
      if (opts.select !== false) {
        userChoseAudio.current = true;
        setEdit((e) => ({ ...e, audio: { ...e.audio, clipId: clip.id, start: 0, offset: opts.offset ?? 0, loop: false, end: undefined } }));
      }
      return null;
    },
    [setEdit],
  );

  /** Add a template's captions and sound layers to the open sticker (the picture is kept); one undo step. */
  const addParts = useCallback(
    (parts: { captions: Caption[]; clips: AudioClip[]; tracks: AudioTrack[] }) => {
      setClips((list) => [...list, ...parts.clips]);
      setEdit((e) => ({ ...e, captions: [...e.captions, ...parts.captions], tracks: [...(e.tracks ?? []), ...parts.tracks] }));
    },
    [setEdit],
  );

  // Stop playback before switching sources. The old source's frames are released only once the
  // new source is on screen (effect below): pausing can re-render synchronously, and a render
  // that still holds the old source must not find its bitmaps already closed.
  const disposeSource = useCallback(() => {
    player.pause();
  }, [player]);
  const shownSource = useRef<LoadedSource | null>(null);
  useEffect(() => {
    const prev = shownSource.current;
    shownSource.current = source;
    if (prev && prev !== source) prev.dispose();
  }, [source]);
  useEffect(() => () => shownSource.current?.dispose(), []);

  /**
   * Extract the video's own sound in the background (never blocks opening the video).
   * Only the interval around `focus` is kept for long videos; it is re-extracted when the selection moves.
   */
  const extractOriginalAudio = useCallback(
    async (src: LoadedSource, focus: number, forceFfmpeg = false) => {
      extractCtl.current?.abort();
      if (src.kind !== 'video') {
        setOriginalStatus('na');
        return;
      }
      const ac = new AbortController();
      extractCtl.current = ac;
      const seq = ++extractSeq.current;
      const mine = () => seq === extractSeq.current && sourceRef.current === src;
      setOriginalStatus('pending');
      setAudioError(null);
      const startedAt = performance.now();
      setAudioProgress({ stage: 'probe', ratio: 0, startedAt });
      try {
        const r = await extractAudio(src.file, src.name, {
          window: audioWindow(src.duration, focus),
          lowMemory: settings.lowMemory,
          signal: ac.signal,
          forceFfmpeg,
          onProgress: (stage, ratio) => {
            if (mine()) setAudioProgress({ stage, ratio, startedAt });
          },
        });
        if (!mine()) return;
        setAudioDiag(r.diagnostics);
        if (r.status === 'ok') {
          setClips((l) => [{ id: 'original', origin: 'original', name: src.name, pcm: r.pcm }, ...l.filter((c) => c.id !== 'original')]);
          setOriginalStatus('ok');
          if (!userChoseAudio.current)
            setEditRaw((e) => (e.audio.clipId === 'original' ? e : { ...e, audio: { ...e.audio, clipId: 'original', linked: true, start: e.trim.start, offset: 0, loop: false } }));
        } else if (r.status === 'none') {
          setOriginalStatus('none');
          setClips((l) => l.filter((c) => c.id !== 'original'));
          setEditRaw((e) => (e.audio.clipId === 'original' ? { ...e, audio: { ...e.audio, clipId: null } } : e));
        } else {
          // Keep the selection on "original": the user sees the error and can retry, nothing goes silent quietly.
          setOriginalStatus(r.status);
          setAudioError(r.status === 'unsupported' ? new AppError('audio-codec', r.codec) : r.error);
        }
      } catch (err) {
        if (!mine()) return;
        const ae = toAppError(err, 'audio-decode');
        if (ae.code === 'cancelled') return;
        setOriginalStatus('failed');
        setAudioError(ae);
      } finally {
        if (mine()) setAudioProgress(null);
      }
    },
    [settings.lowMemory],
  );

  const cancelAudioExtraction = useCallback(() => {
    extractSeq.current++;
    extractCtl.current?.abort();
    extractCtl.current = null;
    setAudioProgress(null);
  }, []);

  const freshEdit = (src: LoadedSource, cap: number): EditState => {
    const e = defaultEdit();
    e.cap = cap;
    e.trim = defaultTrim(src.kind, src.duration, cap);
    e.fit = 'fit';
    return e;
  };

  const loadFile = useCallback(
    /** `prepare` lets a template fill the fresh edit and its sounds before the first render. */
    async (file: File | Blob, fileName: string, prepare?: (e: EditState) => { edit: EditState; clips: AudioClip[] }) => {
      setError(null);
      const kind = classify(file, fileName);
      if (kind === 'audio') {
        setError(new AppError('audio-as-visual'));
        return;
      }
      setBusy('loading');
      try {
        const src = await loadVisual(file, fileName, limitsFor(settings.lowMemory));
        disposeSource();
        maskRef.current = null;
        cancelAudioExtraction();
        let e = freshEdit(src, editRef.current.cap || 5);
        let startClips: AudioClip[] = [];
        // A video starts on its own sound; extraction runs in the background right after.
        if (src.kind === 'video') e.audio = { ...e.audio, clipId: 'original', linked: true, start: e.trim.start };
        if (prepare) ({ edit: e, clips: startClips } = prepare(e));
        userChoseAudio.current = !!prepare && e.audio.clipId !== 'original';
        setClips(startClips);
        setAudioDiag(null);
        setAudioError(null);
        setOriginalStatus(src.kind === 'video' ? 'pending' : 'na');
        sourceRef.current = src;
        setSource(src);
        setEditRaw(e);
        setProjectId(null);
        setName(fileName.replace(/\.[^.]+$/, '').slice(0, 60));
        setDirty(true);
        setPendingVideo(null);
        resetHistory();
        player.t = 0;
        if (src.kind === 'video') void extractOriginalAudio(src, e.trim.start);
        // A photo is exported as PNG + M4A, which needs the local encoder: warm it up while the user edits.
        else if (src.kind === 'image') preloadFFmpeg(settings.lowMemory);
      } catch (err) {
        const ae = toAppError(err, 'unknown');
        setError(ae);
        if (ae.code === 'video-codec') setPendingVideo({ file, name: fileName });
      } finally {
        setBusy(null);
      }
    },
    [settings.lowMemory, disposeSource, resetHistory, player, cancelAudioExtraction, extractOriginalAudio],
  );

  const loadExample = useCallback(
    (label: string) => {
      setError(null);
      disposeSource();
      const src = makeExampleSource(label);
      const e = defaultEdit();
      e.trim = { start: 0, end: 3 };
      e.outline = { enabled: true, width: 8, color: '#ffffff' };
      e.matte = '#1f2421';
      e.captions = [{ id: uid(), text: 'يا سلااام!', x: 0.5, y: 0.13, size: 0.11, color: '#ffffff', strokeColor: '#1f2421', stroke: 0.22 }];
      const beep = effectPcm('beep', SAMPLE_RATE)!;
      const clip: AudioClip = { id: uid(), origin: 'effect', name: 'beep', pcm: beep, effectId: 'beep' };
      e.audio = { ...e.audio, clipId: clip.id, offset: EXAMPLE_CUE, start: 0, linked: false };
      maskRef.current = null;
      cancelAudioExtraction();
      userChoseAudio.current = true;
      setClips([clip]);
      setOriginalStatus('na');
      setAudioDiag(null);
      setAudioError(null);
      setSource(src);
      setEditRaw(e);
      setProjectId(null);
      setName(label);
      setDirty(true);
      resetHistory();
      player.t = 0;
    },
    [player, disposeSource, resetHistory, cancelAudioExtraction],
  );

  /** Retry the original sound; `forceFfmpeg` skips the browser decoders. */
  const retryOriginal = useCallback(
    (forceFfmpeg = false) => {
      const src = sourceRef.current;
      if (!src || src.kind !== 'video') return;
      if (!userChoseAudio.current) setEditRaw((e) => ({ ...e, audio: { ...e.audio, clipId: 'original', linked: true, start: e.trim.start, offset: 0 } }));
      void extractOriginalAudio(src, editRef.current.trim.start, forceFfmpeg);
    },
    [extractOriginalAudio],
  );

  // Mask painting --------------------------------------------------------------
  const beginStroke = useCallback(() => {
    const src = sourceRef.current;
    if (!src) return;
    pushHistory(undefined, true);
    if (!maskRef.current) {
      const m = document.createElement('canvas');
      m.width = src.width;
      m.height = src.height;
      const ctx = m.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, m.width, m.height);
      maskRef.current = m;
    }
    setDirty(true);
  }, [pushHistory]);

  const paint = useCallback((from: { x: number; y: number }, to: { x: number; y: number }, radius: number, mode: 'erase' | 'restore', hardness = 1) => {
    const m = maskRef.current;
    if (!m) return;
    const ctx = m.getContext('2d')!;
    ctx.globalCompositeOperation = mode === 'erase' ? 'destination-out' : 'source-over';
    if (hardness >= 0.99) {
      ctx.strokeStyle = '#fff';
      ctx.fillStyle = '#fff';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = radius * 2;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(to.x, to.y, radius, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Soft brush: radial dabs along the stroke; the solid core is `hardness` of the radius.
      const dist = Math.hypot(to.x - from.x, to.y - from.y);
      const step = Math.max(1, radius * 0.2);
      const n = Math.max(1, Math.ceil(dist / step));
      for (let i = dist === 0 ? n : 1; i <= n; i++) {
        const x = from.x + ((to.x - from.x) * i) / n;
        const y = from.y + ((to.y - from.y) * i) / n;
        const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
        g.addColorStop(0, 'rgba(255,255,255,0.5)');
        g.addColorStop(Math.max(0, Math.min(0.98, hardness)), 'rgba(255,255,255,0.5)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  }, []);

  const endStroke = useCallback(() => {
    setEditRaw((e) => ({ ...e, maskVersion: e.maskVersion + 1 }));
  }, []);

  const clearMask = useCallback(() => {
    if (!maskRef.current) return;
    pushHistory(undefined, true);
    maskRef.current = null;
    setEditRaw((e) => ({ ...e, maskVersion: e.maskVersion + 1 }));
    setDirty(true);
  }, [pushHistory]);

  /** Replace the keep-mask (automatic background removal). Undoable like a brush stroke. */
  const applyMask = useCallback(
    (m: HTMLCanvasElement) => {
      pushHistory(undefined, true);
      maskRef.current = m;
      setEditRaw((e) => ({ ...e, maskVersion: e.maskVersion + 1 }));
      setDirty(true);
    },
    [pushHistory],
  );

  const resetTransform = useCallback(() => setEdit((e) => ({ ...e, fit: 'fit', transform: defaultTransform() })), [setEdit]);

  // Projects ----------------------------------------------------------------------
  const canvasBlob = (c: HTMLCanvasElement, type = 'image/png') => new Promise<Blob | null>((r) => c.toBlob(r, type, 0.85));

  const makeThumb = async (): Promise<Blob | null> => {
    const src = sourceRef.current;
    if (!src) return null;
    await prepareAssets(editRef.current);
    const c = document.createElement('canvas');
    c.width = c.height = 160;
    const img = await src.seekFrame(editRef.current.trim.start);
    drawComposition(c.getContext('2d')!, 160, img, src.width, src.height, editRef.current, {
      background: null,
      mask: maskRef.current,
      scratch: createScratch(),
    });
    return canvasBlob(c, 'image/png');
  };

  const save = useCallback(
    async (fallbackName: string) => {
      const src = sourceRef.current;
      if (!src) return;
      setBusy('saving');
      setError(null);
      try {
        const id = projectId ?? uid();
        const existing = projectId ? await store.getProject(projectId) : undefined;
        const now = Date.now();
        await store.saveProject({
          id,
          name: name.trim() || fallbackName,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
          sourceKind: src.kind,
          sourceName: src.name,
          isExample: !!src.isExample,
          source: src.isExample ? null : src.file,
          mask: maskRef.current ? await canvasBlob(maskRef.current) : null,
          thumb: await makeThumb(),
          edit: editRef.current,
          audios: clipsRef.current
            .filter((c) => c.origin !== 'original')
            .map((c) => ({ id: c.id, origin: c.origin, name: c.name, blob: c.blob, effectId: c.effectId })),
          favorite: existing?.favorite,
          collection: existing?.collection,
        });
        setProjectId(id);
        setDirty(false);
        return id;
      } catch (err) {
        setError(toAppError(err, 'storage-full'));
      } finally {
        setBusy(null);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projectId, name],
  );

  /** Load a stored project record (a saved project or the recovered draft). */
  const openRecord = useCallback(
    async (p: store.StoredProject, exampleLabel: string, opts: { projectId?: string | null; dirty?: boolean } = {}) => {
      setBusy('loading');
      setError(null);
      try {
        const src = p.isExample || !p.source ? makeExampleSource(exampleLabel) : await loadVisual(p.source, p.sourceName, limitsFor(settings.lowMemory));
        disposeSource();
        const list: AudioClip[] = [];
        for (const a of p.audios) {
          try {
            if (a.origin === 'effect' && a.effectId) {
              const pcm = effectPcm(a.effectId, SAMPLE_RATE);
              if (pcm) list.push({ ...a, pcm });
            } else if (a.blob) {
              const pcm = await decodeAudioFile(a.blob, a.name, settings.lowMemory);
              list.push({ ...a, pcm });
            }
          } catch {
            /* a clip that cannot be decoded any more is skipped */
          }
        }
        if (p.mask) {
          const bmp = await createImageBitmap(p.mask);
          const m = document.createElement('canvas');
          m.width = src.width;
          m.height = src.height;
          m.getContext('2d')!.drawImage(bmp, 0, 0, m.width, m.height);
          bmp.close();
          maskRef.current = m;
        } else maskRef.current = null;
        const e: EditState = { ...defaultEdit(), ...p.edit, maskVersion: (p.edit.maskVersion ?? 0) + 1 };
        if (e.audio.clipId && e.audio.clipId !== 'original' && !list.some((c) => c.id === e.audio.clipId)) e.audio = { ...e.audio, clipId: null };
        // Layers whose sound could not be restored are dropped rather than left silent and invisible.
        if (e.tracks) e.tracks = e.tracks.filter((t) => t.clipId === 'original' || list.some((c) => c.id === t.clipId));
        cancelAudioExtraction();
        // A saved project keeps whatever sound was chosen; the original is extracted again in the background.
        userChoseAudio.current = e.audio.clipId !== null && e.audio.clipId !== 'original';
        setAudioDiag(null);
        setAudioError(null);
        setOriginalStatus(src.kind === 'video' ? 'pending' : 'na');
        sourceRef.current = src;
        setClips(list);
        setSource(src);
        setEditRaw(e);
        setProjectId(opts.projectId !== undefined ? opts.projectId : p.id);
        setName(p.name);
        setDirty(!!opts.dirty);
        resetHistory();
        player.t = 0;
        if (src.kind === 'video') void extractOriginalAudio(src, e.trim.start);
      } catch (err) {
        setError(toAppError(err, 'unknown'));
      } finally {
        setBusy(null);
      }
    },
    [settings.lowMemory, player, disposeSource, resetHistory, cancelAudioExtraction, extractOriginalAudio],
  );

  const open = useCallback(
    async (id: string, exampleLabel: string) => {
      try {
        const p = await store.getProject(id);
        if (p) await openRecord(p, exampleLabel);
      } catch (err) {
        setError(toAppError(err, 'storage-unavailable'));
      }
    },
    [openRecord],
  );

  /** Reopen the autosaved draft, still marked unsaved; saving updates the project it came from. */
  const recoverDraft = useCallback(
    async (exampleLabel: string) => {
      const d = await store.getDraft();
      if (d) await openRecord(d, exampleLabel, { projectId: d.projectId, dirty: true });
      return !!d;
    },
    [openRecord],
  );

  const closeProject = useCallback(() => {
    void store.clearDraft().catch(() => undefined);
    cancelAudioExtraction();
    setOriginalStatus('na');
    disposeSource();
    maskRef.current = null;
    setSource(null);
    setClips([]);
    setEditRaw(defaultEdit());
    setProjectId(null);
    setName('');
    setDirty(false);
    setError(null);
    resetHistory();
  }, [disposeSource, resetHistory, cancelAudioExtraction]);

  // Single timeline: the same mix of every sound layer feeds preview and export.
  const clip = clips.find((c) => c.id === edit.audio.clipId) ?? null;
  const duration = selectionDuration(edit);
  const wantKey = useMemo(() => ({ clips, a: edit.audio, tr: edit.tracks, duration }), [clips, edit.audio, edit.tracks, duration]);
  // Heavy processing (pitch, noise reduction, voice effects…) runs in a worker first; the player
  // switches to the new mix when it is ready, so sliders never freeze playback. Exports always
  // mix the current settings (computing anything the worker has not finished).
  // Without such work the new mix is current in the same render as the edit, so one change
  // (e.g. a finished trim drag) reconfigures the player once, not twice.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const jobs = useMemo(() => pendingProcessing(clips, edit, duration, SAMPLE_RATE), [wantKey]);
  const [readyKey, setReadyKey] = useState<unknown>(wantKey);
  useEffect(() => {
    if (!jobs.length) return;
    let live = true;
    void processInWorker(jobs).then(() => live && setReadyKey(wantKey));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantKey]);
  const mixKey = jobs.length ? readyKey : wantKey;
  useEffect(() => {
    player.configure({
      source,
      duration,
      trimStart: edit.trim.start,
      getMix: () => renderProjectMix(clips, edit, duration, SAMPLE_RATE),
      mixKey,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player, source, duration, edit.trim.start, mixKey]);

  useEffect(() => () => player.dispose(), [player]);

  // Long videos keep only a window of their sound: follow the selection when it moves outside.
  const origPcm = clips.find((c) => c.id === 'original')?.pcm;
  const needFrom = Math.max(0, edit.audio.start - edit.audio.offset);
  const needTo = needFrom + duration;
  // A window that would not change (e.g. the track simply ends early) counts as covering.
  const windowOk = (() => {
    if (!source || source.kind !== 'video' || !origPcm) return true;
    const w = audioWindow(source.duration, needFrom);
    if (!w) return true; // whole sound is kept
    return windowCovers(origPcm, needFrom, needTo, source.duration) || Math.abs(w.start - (origPcm.start ?? 0)) < 0.5;
  })();
  useEffect(() => {
    if (!source || originalStatus !== 'ok' || windowOk) return;
    const id = setTimeout(() => void extractOriginalAudio(source, needFrom), 350);
    return () => clearTimeout(id);
  }, [source, originalStatus, windowOk, needFrom, extractOriginalAudio]);

  // The selected original sound is usable only once it covers the selection.
  const originalReady = edit.audio.clipId !== 'original' || (originalStatus === 'ok' && !!origPcm && windowOk);

  // Draft autosave: unsaved work is mirrored to IndexedDB (on this device only) so a crash, a
  // closed tab or an iOS page eviction can be recovered. The source and each sound are written
  // once per editing session; the edit itself is written 1.2 s after the last change.
  const draftRef = useRef<{ token: string; src: boolean; audios: Set<string>; maskV: number; mask: Blob | null } | null>(null);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  useEffect(() => {
    draftRef.current = source ? { token: uid(), src: false, audios: new Set(), maskV: -1, mask: null } : null;
  }, [source]);
  useEffect(() => {
    const d = draftRef.current;
    const src = sourceRef.current;
    if (!d || !src) return;
    if (!dirty) {
      void store.dropDraftState().catch(() => undefined);
      return;
    }
    const id = setTimeout(async () => {
      try {
        if (!d.src) {
          await store.putDraftSource(d.token, src.isExample ? null : src.file);
          d.src = true;
        }
        for (const c of clipsRef.current)
          if (c.blob && c.origin !== 'original' && c.origin !== 'effect' && !d.audios.has(c.id)) {
            await store.putDraftAudio(c.id, c.blob);
            d.audios.add(c.id);
          }
        const e = editRef.current;
        if (d.maskV !== e.maskVersion) {
          d.mask = maskRef.current ? await canvasBlob(maskRef.current) : null;
          d.maskV = e.maskVersion;
        }
        if (draftRef.current !== d) return;
        await store.putDraftState({
          token: d.token,
          projectId,
          name,
          sourceKind: src.kind,
          sourceName: src.name,
          isExample: !!src.isExample,
          mask: d.mask,
          thumb: null,
          edit: e,
          audios: clipsRef.current.filter((c) => c.origin !== 'original').map((c) => ({ id: c.id, origin: c.origin, name: c.name, effectId: c.effectId })),
          updatedAt: Date.now(),
        });
        // Saved (or closed) while this was being written: the draft is not needed.
        if (!dirtyRef.current) await store.dropDraftState();
      } catch {
        /* best effort: an explicit save reports storage errors */
      }
    }, 1200);
    return () => clearTimeout(id);
  }, [dirty, edit, clips, name, source, projectId]);

  // Warn before leaving with unsaved work.
  useEffect(() => {
    const h = (ev: BeforeUnloadEvent) => {
      if (dirty && sourceRef.current) {
        ev.preventDefault();
        ev.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  return {
    source,
    edit,
    clips,
    clip,
    duration,
    originalStatus,
    originalReady,
    audioProgress,
    audioDiag,
    audioError,
    projectId,
    name,
    setName: (n: string) => {
      setName(n);
      setDirty(true);
    },
    dirty,
    busy,
    setBusy,
    error,
    setError,
    notice,
    setNotice,
    settings,
    setSettings,
    canUndo: histLen.past > 0,
    canRedo: histLen.future > 0,
    pendingVideo,
    maskRef,
    player,
    setEdit,
    setTrim,
    setCap,
    selectClip,
    addClip,
    loadFile,
    loadExample,
    retryOriginal,
    cancelAudioExtraction,
    beginStroke,
    paint,
    endStroke,
    clearMask,
    applyMask,
    resetTransform,
    undo,
    redo,
    save,
    open,
    addParts,
    recoverDraft,
    closeProject,
  };
}

export type Editor = ReturnType<typeof useEditorState>;
const Ctx = createContext<Editor | null>(null);

export function EditorProvider({ children }: { children: ReactNode }) {
  const value = useEditorState();
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useEditor(): Editor {
  const v = useContext(Ctx);
  if (!v) throw new Error('EditorProvider missing');
  return v;
}
