import { Undo2 } from 'lucide-react';
import { useEditor } from '../state/editor';
import { useI18n } from '../i18n';
import { isNeutral } from '../lib/adjust';
import { neutralAdjust, type Adjust } from '../lib/types';
import { Button, ColorField, Field, Slider, Toggle, cx } from './ui';

type PresetId = 'none' | 'vivid' | 'bw' | 'vintage' | 'warm' | 'cool' | 'pop';
export const PRESETS: Record<PresetId, Partial<Adjust>> = {
  none: {},
  vivid: { saturation: 40, contrast: 18, sharpness: 25 },
  bw: { grayscale: 100, contrast: 20 },
  vintage: { vintage: 70, contrast: -12, brightness: 6 },
  warm: { temperature: 45, saturation: 10 },
  cool: { temperature: -45, saturation: 5 },
  pop: { saturation: 70, contrast: 35, exposure: 8 },
};

/** Effects tool: filters, picture adjustments, outline, drop shadow and glow. All are exported. */
export function EffectsPanel() {
  const ed = useEditor();
  const { t } = useI18n();
  const { edit } = ed;
  const a = edit.adjust;
  const fx = edit.effects;
  const setA = (k: keyof Adjust) => (v: number) => ed.setEdit((e) => ({ ...e, adjust: { ...e.adjust, [k]: v } }), `adj-${k}`);
  const setFx = <K extends keyof typeof fx>(k: K, p: Partial<(typeof fx)[K]>, key?: string) =>
    ed.setEdit((e) => ({ ...e, effects: { ...e.effects, [k]: { ...e.effects[k], ...p } } }), key);

  const presetNames: Record<PresetId, string> = {
    none: t.presetNone,
    vivid: t.presetVivid,
    bw: t.presetBW,
    vintage: t.presetVintage,
    warm: t.presetWarm,
    cool: t.presetCool,
    pop: t.presetPop,
  };
  const activePreset = (Object.keys(PRESETS) as PresetId[]).find((id) => {
    const want = { ...neutralAdjust(), ...PRESETS[id] };
    return (Object.keys(want) as (keyof Adjust)[]).every((k) => want[k] === a[k]);
  });

  const sliders: { k: keyof Adjust; label: string; min: number; max: number; unit?: string }[] = [
    { k: 'brightness', label: t.brightness, min: -100, max: 100 },
    { k: 'contrast', label: t.contrast, min: -100, max: 100 },
    { k: 'saturation', label: t.saturation, min: -100, max: 100 },
    { k: 'exposure', label: t.exposure, min: -100, max: 100 },
    { k: 'temperature', label: t.temperature, min: -100, max: 100 },
    { k: 'hue', label: t.hue, min: -180, max: 180, unit: '°' },
    { k: 'sharpness', label: t.sharpness, min: 0, max: 100 },
    { k: 'blur', label: t.blurAmount, min: 0, max: 20, unit: 'px' },
    { k: 'grayscale', label: t.grayscale, min: 0, max: 100 },
    { k: 'vintage', label: t.vintage, min: 0, max: 100 },
  ];

  return (
    <div className="flex flex-col gap-5">
      <Field label={t.presets}>
        <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label={t.presets}>
          {(Object.keys(PRESETS) as PresetId[]).map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={activePreset === id}
              onClick={() => ed.setEdit((e) => ({ ...e, adjust: { ...neutralAdjust(), ...PRESETS[id] } }))}
              data-testid={`preset-${id}`}
              className={cx('min-h-10 rounded-xl px-1 text-xs font-bold', activePreset === id ? 'bg-mint-soft text-ink ring-2 ring-mint-2' : 'bg-paper-2 hover:bg-line')}
            >
              {presetNames[id]}
            </button>
          ))}
        </div>
      </Field>

      <Field label={t.adjustments}>
        {sliders.map((s) => (
          <Slider key={s.k} label={s.label} value={a[s.k]} min={s.min} max={s.max} step={1} onChange={setA(s.k)} format={(v) => `${v > 0 && s.min < 0 ? '+' : ''}${v}${s.unit ?? ''}`} />
        ))}
        <Button size="sm" variant="ghost" disabled={isNeutral(a)} onClick={() => ed.setEdit((e) => ({ ...e, adjust: neutralAdjust() }))} data-testid="adjust-reset">
          <Undo2 size={16} /> {t.resetAdjust}
        </Button>
      </Field>

      <Field label={t.outline}>
        <Toggle label={t.outline} checked={edit.outline.enabled} onChange={(v) => ed.setEdit((e) => ({ ...e, outline: { ...e.outline, enabled: v } }))} />
        {edit.outline.enabled && (
          <>
            <Slider label={t.outlineWidth} value={edit.outline.width} min={2} max={24} step={1} onChange={(v) => ed.setEdit((e) => ({ ...e, outline: { ...e.outline, width: v } }), 'outline')} format={(v) => `${v}px`} />
            <ColorField label={t.textColor} value={edit.outline.color} onChange={(v) => ed.setEdit((e) => ({ ...e, outline: { ...e.outline, color: v } }), 'outline-c')} />
          </>
        )}
      </Field>

      <Field label={t.shadow}>
        <Toggle label={t.shadow} checked={fx.shadow.enabled} onChange={(v) => setFx('shadow', { enabled: v })} />
        {fx.shadow.enabled && (
          <>
            <Slider label={t.shadowBlur} value={fx.shadow.blur} min={0} max={40} step={1} onChange={(v) => setFx('shadow', { blur: v }, 'sh-b')} format={(v) => `${v}px`} />
            <Slider label={t.shadowX} value={fx.shadow.x} min={-40} max={40} step={1} onChange={(v) => setFx('shadow', { x: v }, 'sh-x')} format={(v) => `${v}px`} />
            <Slider label={t.shadowY} value={fx.shadow.y} min={-40} max={40} step={1} onChange={(v) => setFx('shadow', { y: v }, 'sh-y')} format={(v) => `${v}px`} />
            <Slider label={t.opacity} value={fx.shadow.opacity} min={0} max={1} step={0.01} onChange={(v) => setFx('shadow', { opacity: v }, 'sh-o')} format={(v) => `${Math.round(v * 100)}%`} />
            <ColorField label={t.shadowColor} value={fx.shadow.color} onChange={(v) => setFx('shadow', { color: v }, 'sh-c')} />
          </>
        )}
      </Field>

      <Field label={t.glow}>
        <Toggle label={t.glow} checked={fx.glow.enabled} onChange={(v) => setFx('glow', { enabled: v })} />
        {fx.glow.enabled && (
          <>
            <Slider label={t.glowSize} value={fx.glow.size} min={2} max={48} step={1} onChange={(v) => setFx('glow', { size: v }, 'gl-s')} format={(v) => `${v}px`} />
            <Slider label={t.glowStrength} value={fx.glow.strength} min={1} max={4} step={1} onChange={(v) => setFx('glow', { strength: v }, 'gl-k')} />
            <ColorField label={t.glowColor} value={fx.glow.color} onChange={(v) => setFx('glow', { color: v }, 'gl-c')} />
          </>
        )}
      </Field>
    </div>
  );
}
