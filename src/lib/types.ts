// Shared composition model. Preview and every export path read the same objects.

export type SourceKind = 'image' | 'frames' | 'video';

/** Mono PCM at a fixed sample rate. Kept engine-agnostic so it can be mixed and tested in Node. */
export interface Pcm {
  sampleRate: number;
  data: Float32Array;
  /** Clip time (seconds) of the first sample. Long videos keep only a window of their sound in memory. */
  start?: number;
}

export type AudioOrigin = 'original' | 'file' | 'mic' | 'effect';

export interface AudioClip {
  id: string;
  origin: AudioOrigin;
  name: string;
  pcm: Pcm;
  /** The bytes needed to restore this clip from a saved project (absent for "original" and effects). */
  blob?: Blob;
  effectId?: string;
}

export type LayerKind = 'text' | 'shape' | 'emoji';
export type ShapeKind = 'rect' | 'circle' | 'star' | 'heart' | 'arrow' | 'bubble' | 'burst' | 'sparkle' | 'marks';

/** A layer above the picture: text, a shape or an emoji. (Named Caption since v1, when only text existed.) */
export interface Caption {
  id: string;
  /** Absent in v1 projects = text. */
  kind?: LayerKind;
  /** For kind 'shape'. */
  shape?: ShapeKind;
  /** Text, or the emoji for kind 'emoji'. */
  text: string;
  /** Centre position, normalised 0..1 of the square canvas. */
  x: number;
  y: number;
  /** Font size as a fraction of the canvas side. */
  size: number;
  color: string;
  strokeColor: string;
  /** Stroke width as a fraction of font size. */
  stroke: number;
  /** Clockwise rotation in degrees around the centre (absent in v1 projects = 0). */
  rotation?: number;
  /** Locked layers cannot be moved, resized or rotated on the canvas. */
  locked?: boolean;
  /** Hidden layers are neither previewed nor exported. */
  hidden?: boolean;
  /** 0..1, absent = 1. */
  opacity?: number;

  // ── Typography (Phase 4; all optional so older projects keep their look) ──
  /** Font id from FONTS, or a user font id. Absent = Tajawal. */
  font?: string;
  /** Absent = bold (the v1 look). */
  bold?: boolean;
  italic?: boolean;
  /** Second colour of a gradient fill; absent/null = solid `color`. */
  color2?: string | null;
  /** Gradient direction in degrees (0 = left→right, 90 = top→bottom). */
  gradAngle?: number;
  /** Drop shadow; blur/x/y as fractions of the font size. */
  shadow?: { color: string; blur: number; x: number; y: number } | null;
  /** Soft glow; size as a fraction of the font size. */
  glow?: { color: string; size: number } | null;
  /** Letter spacing as a fraction of the font size (Arabic uses kashida so letters stay joined). */
  spacing?: number;
  /** Line height multiplier, absent = 1.18. */
  lineHeight?: number;
  align?: 'left' | 'center' | 'right';
  /** Box behind the text; pad as a fraction of the font size, radius 0..1 of the box height. */
  bg?: { color: string; opacity: number; pad: number; radius: number } | null;

  // ── Timing and animation (any layer kind) ──
  /** Seconds from the start of the sticker; absent = 0. */
  start?: number;
  /** Seconds from the start of the sticker; absent = until the end. */
  end?: number;
  animIn?: AnimIn | null;
  /** Play the entrance in reverse when the layer ends before the sticker does. */
  animOut?: boolean;
  animLoop?: AnimLoop | null;
}

export type AnimIn = 'fade' | 'pop' | 'slide' | 'zoom' | 'bounce';
export type AnimLoop = 'shake' | 'pulse';

/** A font the user imported from a file; stored with the project so it renders the same later. */
export interface UserFont {
  id: string;
  name: string;
  data: Blob;
}

export interface Transform {
  scale: number;
  /** Pan, as a fraction of the canvas side. */
  x: number;
  y: number;
  /** Degrees. */
  rotation: number;
  flipH: boolean;
  flipV: boolean;
}

export interface AudioSettings {
  clipId: string | null;
  /** Seconds into the clip that line up with output time `offset`. */
  start: number;
  /** Output time (s) where clip time `start` plays. Positive delays the sound. */
  offset: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  loop: boolean;
  /** Original audio follows video trimming while linked. */
  linked: boolean;

  // ── Audio studio (Phase 5; optional so older projects sound exactly the same) ──
  /** Clip time (s) where the region stops; absent = end of the clip. */
  end?: number;
  /** Tempo 0.5..2 (pitch kept). */
  speed?: number;
  /** Semitones -12..12 (duration kept). */
  pitch?: number;
  /** Shelf EQ gains in dB, -12..12. */
  bass?: number;
  treble?: number;
  /** Scale the processed track to -1 dBFS peak. */
  normalize?: boolean;
  /** Noise reduction strength 0..1. */
  denoise?: number;
  /** Voice effects, applied in a fixed order. */
  voice?: VoiceFx[];
  mute?: boolean;
  solo?: boolean;
}

export type VoiceFx = 'robot' | 'deep' | 'high' | 'echo' | 'reverb' | 'distortion' | 'telephone';

/** An extra sound layer mixed with the main sound (effects, music, a second voice, a split part). */
export interface AudioTrack extends AudioSettings {
  id: string;
  clipId: string;
}

/** Picture adjustments; every value is 0 when neutral. Ranges in comments. */
export interface Adjust {
  /** -100..100 */ brightness: number;
  /** -100..100 */ contrast: number;
  /** -100..100 */ saturation: number;
  /** -100..100 (±2 stops) */ exposure: number;
  /** -100..100 (cool..warm) */ temperature: number;
  /** -180..180 degrees */ hue: number;
  /** 0..100 */ sharpness: number;
  /** 0..20 output px */ blur: number;
  /** 0..100 */ grayscale: number;
  /** 0..100 */ vintage: number;
}

export interface Effects {
  shadow: { enabled: boolean; color: string; blur: number; x: number; y: number; opacity: number };
  glow: { enabled: boolean; color: string; size: number; strength: number };
}

export type BackgroundKind = 'none' | 'solid' | 'gradient' | 'blur' | 'image';
export type MatteMode = 'color' | 'blur' | 'cover';
export interface Background {
  kind: BackgroundKind;
  color: string;
  color2: string;
  /** Gradient angle in degrees. */
  angle: number;
  /** For kind 'image' (stored with the project, never uploaded). */
  image: Blob | null;
}

/** Normalised crop of the source (0..1). */
export interface Crop {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface EditState {
  fit: 'fit' | 'fill';
  transform: Transform;
  outline: { enabled: boolean; width: number; color: string };
  captions: Caption[];
  /** Solid matte for MP4 (cannot keep transparency). */
  matte: string;
  /**
   * How an opaque MP4 fills the transparent areas of a transparent sticker (the project itself stays
   * transparent): the matte colour, the picture blurred behind itself, or the picture cropped to fill
   * the square. Absent in older projects: 'color'.
   */
  matteMode?: MatteMode;
  /** Source-time selection (seconds). For still images start is 0 and end is the hold duration. */
  trim: { start: number; end: number };
  audio: AudioSettings;
  /** Product cap for the selection, 1..10 seconds. */
  cap: number;
  /** Bumped when the erase mask changes, so renderers know to refresh. */
  maskVersion: number;
  /** Phase 3 (absent in older projects; filled with defaults on load). */
  adjust: Adjust;
  effects: Effects;
  background: Background;
  crop: Crop | null;
  /** Opacity of the picture/video layer, 0..1. */
  opacity: number;
  /** Fonts imported from files, kept with the project (absent in older projects). */
  fonts?: UserFont[];
  /** Extra sound layers above the main sound (absent in older projects). */
  tracks?: AudioTrack[];
  /** Public id of the community sticker this private copy was made from (remix). */
  remixOf?: string | null;
}

export const neutralAdjust = (): Adjust => ({ brightness: 0, contrast: 0, saturation: 0, exposure: 0, temperature: 0, hue: 0, sharpness: 0, blur: 0, grayscale: 0, vintage: 0 });
export const defaultEffects = (): Effects => ({
  shadow: { enabled: false, color: '#000000', blur: 14, x: 0, y: 8, opacity: 0.55 },
  glow: { enabled: false, color: '#3ee0a6', size: 18, strength: 2 },
});
export const defaultBackground = (): Background => ({ kind: 'none', color: '#3ee0a6', color2: '#1f6feb', angle: 135, image: null });

export const MAX_CAP = 10;
export const DEFAULT_CAP = 5;
export const DEFAULT_STILL_DURATION = 3;
export const OUTPUT_SIZE = 512;
export const SAMPLE_RATE = 48000;

export const defaultTransform = (): Transform => ({ scale: 1, x: 0, y: 0, rotation: 0, flipH: false, flipV: false });

export const defaultEdit = (): EditState => ({
  fit: 'fit',
  transform: defaultTransform(),
  outline: { enabled: false, width: 8, color: '#ffffff' },
  captions: [],
  matte: '#ffffff',
  trim: { start: 0, end: DEFAULT_STILL_DURATION },
  audio: { clipId: null, start: 0, offset: 0, volume: 1, fadeIn: 0, fadeOut: 0, loop: false, linked: true },
  cap: DEFAULT_CAP,
  maskVersion: 0,
  adjust: neutralAdjust(),
  effects: defaultEffects(),
  background: defaultBackground(),
  crop: null,
  opacity: 1,
});
