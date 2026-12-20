import { useSyncExternalStore } from 'react';
import { FileAudio, Film, Headphones, Link2, Link2Off, Mic, Scissors, Trash2, Volume2, VolumeX, Wand2 } from 'lucide-react';
import { useEditor } from '../state/editor';
import { useI18n, type Strings } from '../i18n';
import { EFFECTS } from '../lib/effects';
import { MAIN_TRACK, clipTimeOf, projectTracks, trackRegion, type TrackLike } from '../lib/audioMix';
import { newId } from '../lib/storage';
import { round3 } from '../lib/timeline';
import type { AudioClip, AudioSettings, AudioTrack, VoiceFx } from '../lib/types';
import { Button, Field, IconButton, Section, Slider, Toggle, cx } from './ui';

const VOICES: VoiceFx[] = ['robot', 'deep', 'high', 'echo', 'reverb', 'distortion', 'telephone'];

export function clipLabel(t: Strings, lang: string, c: AudioClip | undefined): string {
  if (!c) return '…';
  if (c.origin === 'original') return t.originalAudio;
  if (c.origin === 'mic') return t.record;
  if (c.origin === 'effect') {
    const fx = EFFECTS.find((e) => e.id === c.effectId);
    return (lang === 'ar' ? fx?.nameAr : fx?.nameEn) ?? c.name;
  }
  return c.name;
}

const ClipIcon = ({ c }: { c: AudioClip | undefined }) => (c?.origin === 'original' ? <Film size={16} /> : c?.origin === 'mic' ? <Mic size={16} /> : c?.origin === 'effect' ? <Wand2 size={16} /> : <FileAudio size={16} />);

/** Apply a change to the main sound or to one extra layer. */
export function usePatchTrack() {
  const ed = useEditor();
  return (id: string, p: Partial<Omit<AudioSettings, 'clipId'>>, key?: string) =>
    ed.setEdit(
      (e) => (id === MAIN_TRACK ? { ...e, audio: { ...e.audio, ...p } } : { ...e, tracks: (e.tracks ?? []).map((t) => (t.id === id ? { ...t, ...p } : t)) }),
      key ? `${key}-${id}` : undefined,
    );
}

/** Every sound layer: select, mute, solo, delete. */
export function SoundLayerList({ selected, setSelected }: { selected: string; setSelected: (id: string) => void }) {
  const ed = useEditor();
  const { t, lang } = useI18n();
  const patch = usePatchTrack();
  const tracks = projectTracks(ed.edit);
  if (!tracks.length) return null;
  const remove = (tr: TrackLike) => {
    if (tr.id === MAIN_TRACK) ed.selectClip(null);
    else ed.setEdit((e) => ({ ...e, tracks: (e.tracks ?? []).filter((x) => x.id !== tr.id) }));
    setSelected(MAIN_TRACK);
  };
  return (
    <Field label={t.soundLayers}>
      <ul className="flex flex-col gap-1" data-testid="sound-layers">
        {tracks.map((tr) => {
          const c = ed.clips.find((x) => x.id === tr.clipId);
          const sel = selected === tr.id;
          return (
            <li key={tr.id} className={cx('flex items-center gap-1 rounded-xl p-1', sel ? 'bg-mint-soft ring-1 ring-mint-2' : 'bg-paper-2')} data-testid="sound-layer" data-id={tr.id}>
              <button type="button" aria-pressed={sel} onClick={() => setSelected(tr.id)} className="flex min-h-10 min-w-0 flex-1 items-center gap-2 px-2 text-start text-sm font-bold">
                <ClipIcon c={c} />
                <span className={cx('truncate', tr.mute && 'line-through opacity-60')} dir="auto">
                  {clipLabel(t, lang, c)}
                </span>
                {tr.id === MAIN_TRACK && <span className="shrink-0 rounded bg-paper px-1.5 text-[10px] text-mute">{t.layerMain}</span>}
              </button>
              <IconButton label={tr.mute ? t.unmute : t.mute} aria-pressed={!!tr.mute} active={!!tr.mute} onClick={() => patch(tr.id, { mute: !tr.mute })} data-testid="sound-mute">
                {tr.mute ? <VolumeX size={16} /> : <Volume2 size={16} />}
              </IconButton>
              <IconButton label={tr.solo ? t.unsolo : t.solo} aria-pressed={!!tr.solo} active={!!tr.solo} onClick={() => patch(tr.id, { solo: !tr.solo })} data-testid="sound-solo">
                <Headphones size={16} />
              </IconButton>
              <IconButton label={t.deleteLayer} onClick={() => remove(tr)} data-testid="sound-delete">
                <Trash2 size={16} />
              </IconButton>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-mute">{t.soundLayersHint}</p>
    </Field>
  );
}

/** Settings of the selected sound layer. */
export function SoundLayerControls({ selected, setSelected }: { selected: string; setSelected: (id: string) => void }) {
  const ed = useEditor();
  const { t } = useI18n();
  const patchTrack = usePatchTrack();
  // Follow the playhead so "split" is enabled exactly where it can cut.
  const T = useSyncExternalStore(
    (cb) => ed.player.subscribe(cb),
    () => Math.round(ed.player.time * 20) / 20, // 50 ms steps: enough for the split button, few re-renders while playing
  );
  const tracks = projectTracks(ed.edit);
  const tr = tracks.find((x) => x.id === selected) ?? tracks[0];
  if (!tr) return null;
  const clip = ed.clips.find((c) => c.id === tr.clipId);
  const isMain = tr.id === MAIN_TRACK;
  const lockedToVideo = isMain && clip?.origin === 'original' && tr.linked;
  const set = (p: Partial<Omit<AudioSettings, 'clipId'>>, key?: string) => patchTrack(tr.id, p, key);
  const D = ed.duration;
  const region = trackRegion(tr, clip?.pcm ?? null);
  const clipEnd = clip ? (clip.pcm.start ?? 0) + clip.pcm.data.length / clip.pcm.sampleRate : 0;
  const canSplit = !!clip && !tr.loop && T > region.start + 0.05 && T < Math.min(D, region.start + region.length) - 0.05;

  const split = () => {
    if (!canSplit) return;
    const at = round3(clipTimeOf(tr, T));
    const id = newId();
    const second: AudioTrack = { ...tr, id, clipId: tr.clipId!, start: at, offset: round3(T), end: tr.end, linked: false, loop: false, fadeIn: 0 };
    ed.setEdit((e) => {
      const first = { end: at, fadeOut: 0, loop: false, ...(isMain ? { linked: false } : {}) };
      const tracksNext = (e.tracks ?? []).map((x) => (x.id === tr.id ? { ...x, ...first } : x));
      return { ...e, audio: isMain ? { ...e.audio, ...first } : e.audio, tracks: [...tracksNext, second] };
    });
    setSelected(id);
  };

  const voices = tr.voice ?? [];
  const toggleVoice = (v: VoiceFx) => {
    let next = voices.includes(v) ? voices.filter((x) => x !== v) : [...voices, v];
    // Deep and high-pitched are opposite pitch moves: one at a time.
    if (v === 'deep' && next.includes('deep')) next = next.filter((x) => x !== 'high');
    if (v === 'high' && next.includes('high')) next = next.filter((x) => x !== 'deep');
    set({ voice: next.length ? next : undefined });
  };

  const num = (label: string, value: number, onChange: (v: number) => void, testid: string, max: number) => (
    <label className="flex flex-col gap-1 text-xs text-ink-2">
      {label}
      <input
        type="number"
        inputMode="decimal"
        step={0.05}
        min={0}
        max={round3(max)}
        value={round3(value)}
        data-testid={testid}
        onChange={(ev) => {
          const v = parseFloat(ev.target.value);
          if (Number.isFinite(v)) onChange(v);
        }}
        className="ltr tabular h-10 w-24 rounded-xl border border-line bg-surface px-2 text-[16px]"
      />
    </label>
  );

  return (
    <div className="flex flex-col gap-2" data-testid="sound-controls">
      <Field label={t.volume}>
        {isMain && clip?.origin === 'original' && (
          <Button size="sm" variant="ghost" onClick={() => set(tr.linked ? { linked: false } : { linked: true, start: ed.edit.trim.start, offset: 0, speed: 1, end: undefined })} data-testid="link-toggle">
            {tr.linked ? <Link2 size={16} /> : <Link2Off size={16} />} {tr.linked ? `${t.linked} · ${t.unlink}` : t.relink}
          </Button>
        )}
        <Slider label={t.volume} value={tr.volume} min={0} max={2} step={0.01} onChange={(v) => set({ volume: v }, 'vol')} format={(v) => `${Math.round(v * 100)}%`} />
        {!lockedToVideo && <Slider label={t.audioOffset} value={tr.offset} min={-10} max={10} step={0.01} onChange={(v) => set({ offset: v }, 'offset')} format={(v) => `${v.toFixed(2)}s`} />}
        <Slider label={t.fadeIn} value={tr.fadeIn} min={0} max={1} step={0.01} onChange={(v) => set({ fadeIn: v }, 'fi')} format={(v) => `${v.toFixed(2)}s`} />
        <Slider label={t.fadeOut} value={tr.fadeOut} min={0} max={1} step={0.01} onChange={(v) => set({ fadeOut: v }, 'fo')} format={(v) => `${v.toFixed(2)}s`} />
        {!lockedToVideo && <Toggle label={t.loop} checked={tr.loop} onChange={(v) => set({ loop: v })} />}
        {!lockedToVideo && clip && (
          <div className="flex flex-wrap items-end gap-2">
            {num(t.regionFrom, tr.start, (v) => set({ start: Math.max(clip.pcm.start ?? 0, Math.min(v, (tr.end ?? clipEnd) - 0.05)) }, 'rstart'), 'region-start', clipEnd)}
            {num(t.regionTo, tr.end ?? clipEnd, (v) => set({ end: v >= clipEnd - 0.001 ? undefined : Math.max(tr.start + 0.05, v) }, 'rend'), 'region-end', clipEnd)}
          </div>
        )}
        <Button size="sm" onClick={split} disabled={!canSplit} className="self-start" data-testid="sound-split">
          <Scissors size={16} /> {t.splitAtPlayhead}
        </Button>
      </Field>

      <Section label={t.speedPitch} testid="sec-speed" badge={(tr.speed ?? 1) !== 1 || !!tr.pitch}>
        {lockedToVideo ? (
          <p className="text-xs text-mute">{t.speedLockedNote}</p>
        ) : (
          <Slider label={t.speed} value={tr.speed ?? 1} min={0.5} max={2} step={0.05} onChange={(v) => set({ speed: Math.abs(v - 1) < 0.001 ? undefined : v }, 'speed')} format={(v) => `${v.toFixed(2)}×`} />
        )}
        <Slider label={t.pitch} value={tr.pitch ?? 0} min={-12} max={12} step={1} onChange={(v) => set({ pitch: v || undefined }, 'pitch')} format={(v) => `${v > 0 ? '+' : ''}${v}`} />
      </Section>

      <Section label={t.eqSection} testid="sec-eq" badge={!!tr.bass || !!tr.treble}>
        <Slider label={t.bass} value={tr.bass ?? 0} min={-12} max={12} step={1} onChange={(v) => set({ bass: v || undefined }, 'bass')} format={(v) => `${v > 0 ? '+' : ''}${v} dB`} />
        <Slider label={t.treble} value={tr.treble ?? 0} min={-12} max={12} step={1} onChange={(v) => set({ treble: v || undefined }, 'treble')} format={(v) => `${v > 0 ? '+' : ''}${v} dB`} />
      </Section>

      <Section label={t.cleanup} testid="sec-cleanup" badge={!!tr.normalize || !!tr.denoise}>
        <Toggle label={t.normalizeOn} hint={t.normalizeHint} checked={!!tr.normalize} onChange={(v) => set({ normalize: v || undefined })} />
        <Slider label={t.denoise} value={tr.denoise ?? 0} min={0} max={1} step={0.05} onChange={(v) => set({ denoise: v || undefined }, 'dn')} format={(v) => `${Math.round(v * 100)}%`} />
        <p className="text-xs text-mute">{t.denoiseHint}</p>
      </Section>

      <Section label={t.voiceFx} testid="sec-voice" badge={voices.length > 0} open={voices.length > 0}>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t.voiceFx}>
          {VOICES.map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={voices.includes(v)}
              onClick={() => toggleVoice(v)}
              data-testid={`voice-${v}`}
              className={cx('min-h-10 rounded-xl px-3 text-sm font-bold', voices.includes(v) ? 'bg-mint-soft text-ink ring-2 ring-mint-2' : 'bg-paper-2 text-ink-2 hover:bg-line/60')}
            >
              {t[`voice_${v}`]}
            </button>
          ))}
        </div>
      </Section>
      <p className="text-xs text-mute">{t.mixNote}</p>
    </div>
  );
}
