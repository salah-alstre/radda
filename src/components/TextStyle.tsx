import { useRef, type ReactNode } from 'react';
import { Bold, FileType, Italic } from 'lucide-react';
import { useEditor } from '../state/editor';
import { useI18n } from '../i18n';
import { FONTS, importFontFile } from '../lib/fonts';
import { ANIM_IN, ANIM_LOOP, layerWindow } from '../lib/motion';
import { hasArabic } from '../lib/compose';
import { newId } from '../lib/storage';
import { toAppError } from '../lib/errors';
import { selectionDuration, round3 } from '../lib/timeline';
import type { AnimIn, AnimLoop, Caption } from '../lib/types';
import { Button, ColorField, IconButton, Section, Segmented, Slider, Toggle, cx } from './ui';

type Patch = (p: Partial<Caption>, key?: string) => void;

/** Wrapping single-choice chips (radiogroup). */
export function Chips<T extends string>({ label, value, options, onChange, testid }: { label: string; value: T; options: { value: T; label: ReactNode; style?: React.CSSProperties }[]; onChange: (v: T) => void; testid?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-ink-2">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            onClick={() => onChange(o.value)}
            data-testid={testid ? `${testid}-${o.value}` : undefined}
            style={o.style}
            className={cx('min-h-10 rounded-xl px-3 text-sm font-bold transition-colors', value === o.value ? 'bg-mint-soft text-ink ring-2 ring-mint-2' : 'bg-paper-2 text-ink-2 hover:bg-line/60')}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const DEF_SHADOW = { color: '#000000', blur: 0.15, x: 0.04, y: 0.08 };
const DEF_GLOW = { color: '#3ee0a6', size: 0.35 };
const DEF_BOX = { color: '#000000', opacity: 0.6, pad: 0.35, radius: 0.45 };

/** Typography controls for one text layer. */
export function TextStyleControls({ cur, patch, canvasAlign }: { cur: Caption; patch: Patch; canvasAlign: ReactNode }) {
  const ed = useEditor();
  const { t, err } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  const userFonts = ed.edit.fonts ?? [];
  const arabic = hasArabic(cur.text);
  const fontId = cur.font ?? 'tajawal';

  const onFontFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const f = await importFontFile(file, newId());
      ed.setEdit((e) => ({ ...e, fonts: [...(e.fonts ?? []), f], captions: e.captions.map((c) => (c.id === cur.id ? { ...c, font: f.id } : c)) }));
    } catch (e) {
      ed.setError(toAppError(e, 'font-invalid'));
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <Section label={t.font} open testid="sec-font">
        <div role="radiogroup" aria-label={t.font} className="grid grid-cols-2 gap-1.5" data-testid="font-list">
          {[...FONTS.map((f) => ({ id: f.id, family: `"${f.family}"`, label: f.label, latinOnly: !f.scripts.includes('ar') })), ...userFonts.map((f) => ({ id: f.id, family: `"RaddaUser-${f.id.replace(/[^\w-]/g, '')}"`, label: f.name, latinOnly: false }))].map((f) => (
            <button
              key={f.id}
              type="button"
              role="radio"
              aria-checked={fontId === f.id}
              onClick={() => patch({ font: f.id })}
              data-testid={`font-${f.id}`}
              className={cx('flex min-h-12 flex-col items-start justify-center rounded-xl px-2.5 py-1 text-start', fontId === f.id ? 'bg-mint-soft ring-2 ring-mint-2' : 'bg-paper-2 hover:bg-line/60')}
            >
              <span className="text-lg leading-6" style={{ fontFamily: f.family }} dir="auto">
                {f.latinOnly ? 'Abc' : 'أبجد Abc'}
              </span>
              <span className="truncate text-[11px] text-mute" dir="auto">
                {f.label}
                {f.latinOnly && arabic ? ` · ${t.fontLatinOnly}` : ''}
              </span>
            </button>
          ))}
        </div>
        <input ref={fileRef} type="file" accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2" className="hidden" data-testid="font-input" onChange={(e) => void onFontFile(e.target.files?.[0]).finally(() => (e.target.value = ''))} />
        <Button size="sm" onClick={() => fileRef.current?.click()} className="self-start" data-testid="font-import">
          <FileType size={16} /> {t.fontImport}
        </Button>
        <p className="text-xs text-mute">{t.fontImportNote}</p>
        {ed.error?.code === 'font-invalid' && <p className="text-xs text-danger">{err('font-invalid')}</p>}
        <div className="flex items-center gap-1" role="group" aria-label={t.textStyle}>
          <IconButton label={t.bold} active={cur.bold ?? true} aria-pressed={cur.bold ?? true} onClick={() => patch({ bold: !(cur.bold ?? true) })} data-testid="text-bold">
            <Bold size={18} />
          </IconButton>
          <IconButton label={t.italic} active={!!cur.italic} aria-pressed={!!cur.italic} onClick={() => patch({ italic: !cur.italic })} data-testid="text-italic">
            <Italic size={18} />
          </IconButton>
        </div>
      </Section>

      <Section label={t.textFill} open testid="sec-fill">
        <Segmented
          label={t.textFill}
          value={cur.color2 ? 'gradient' : 'solid'}
          onChange={(v) => patch({ color2: v === 'gradient' ? (cur.color === '#3ee0a6' ? '#4dabf7' : '#3ee0a6') : null })}
          options={[
            { value: 'solid', label: <span data-testid="fill-solid">{t.fillSolid}</span> },
            { value: 'gradient', label: <span data-testid="fill-gradient">{t.fillGradient}</span> },
          ]}
        />
        <ColorField label={t.textColor} value={cur.color} onChange={(v) => patch({ color: v }, 'color')} />
        {cur.color2 && (
          <>
            <ColorField label={t.gradientEnd} value={cur.color2} onChange={(v) => patch({ color2: v }, 'color2')} />
            <Slider label={t.bgAngle} value={cur.gradAngle ?? 90} min={0} max={360} step={5} onChange={(v) => patch({ gradAngle: v }, 'gangle')} format={(v) => `${Math.round(v)}°`} />
          </>
        )}
      </Section>

      <Section label={t.outlineShadow} testid="sec-outline" badge={!!cur.shadow || !!cur.glow}>
        <ColorField label={t.strokeColor} value={cur.strokeColor} onChange={(v) => patch({ strokeColor: v }, 'scolor')} />
        <Slider label={t.strokeWidth} value={cur.stroke} min={0} max={0.5} step={0.01} onChange={(v) => patch({ stroke: v }, 'stroke')} format={(v) => `${Math.round(v * 100)}%`} />
        <Toggle label={t.textShadow} checked={!!cur.shadow} onChange={(v) => patch({ shadow: v ? DEF_SHADOW : null })} />
        {cur.shadow && (
          <>
            <ColorField label={t.shadowColor} value={cur.shadow.color} onChange={(v) => patch({ shadow: { ...cur.shadow!, color: v } }, 'tsc')} />
            <Slider label={t.shadowBlur} value={cur.shadow.blur} min={0} max={0.6} step={0.01} onChange={(v) => patch({ shadow: { ...cur.shadow!, blur: v } }, 'tsb')} format={(v) => `${Math.round(v * 100)}%`} />
            <Slider label={t.shadowX} value={cur.shadow.x} min={-0.3} max={0.3} step={0.01} onChange={(v) => patch({ shadow: { ...cur.shadow!, x: v } }, 'tsx')} format={(v) => `${Math.round(v * 100)}%`} />
            <Slider label={t.shadowY} value={cur.shadow.y} min={-0.3} max={0.3} step={0.01} onChange={(v) => patch({ shadow: { ...cur.shadow!, y: v } }, 'tsy')} format={(v) => `${Math.round(v * 100)}%`} />
          </>
        )}
        <Toggle label={t.textGlow} checked={!!cur.glow} onChange={(v) => patch({ glow: v ? DEF_GLOW : null })} />
        {cur.glow && (
          <>
            <ColorField label={t.glowColor} value={cur.glow.color} onChange={(v) => patch({ glow: { ...cur.glow!, color: v } }, 'tgc')} />
            <Slider label={t.glowSize} value={cur.glow.size} min={0.05} max={1} step={0.01} onChange={(v) => patch({ glow: { ...cur.glow!, size: v } }, 'tgs')} format={(v) => `${Math.round(v * 100)}%`} />
          </>
        )}
      </Section>

      <Section label={t.spacingLayout} testid="sec-spacing" badge={!!cur.spacing || (cur.lineHeight ?? 1.18) !== 1.18 || (cur.align ?? 'center') !== 'center'}>
        <Slider label={t.letterSpacing} value={cur.spacing ?? 0} min={-0.1} max={0.6} step={0.01} onChange={(v) => patch({ spacing: Math.abs(v) < 0.005 ? 0 : v }, 'spacing')} format={(v) => `${Math.round(v * 100)}%`} />
        {arabic && <p className="text-xs text-mute">{t.letterSpacingNote}</p>}
        <Slider label={t.lineHeight} value={cur.lineHeight ?? 1.18} min={0.8} max={2.2} step={0.02} onChange={(v) => patch({ lineHeight: v }, 'lh')} format={(v) => `${v.toFixed(2)}×`} />
        {/* Physical directions: the canvas is the same in Arabic and English. */}
        <div className="ltr">
          <Segmented
            label={t.textAlign}
            value={cur.align ?? 'center'}
            onChange={(v) => patch({ align: v })}
            options={[
              { value: 'left', label: <span data-testid="talign-left">{t.textAlignLeft}</span> },
              { value: 'center', label: <span data-testid="talign-center">{t.textAlignCenter}</span> },
              { value: 'right', label: <span data-testid="talign-right">{t.textAlignRight}</span> },
            ]}
          />
        </div>
        {canvasAlign}
      </Section>

      <Section label={t.textBox} testid="sec-box" badge={!!cur.bg}>
        <Toggle label={t.textBoxOn} checked={!!cur.bg} onChange={(v) => patch({ bg: v ? DEF_BOX : null })} />
        {cur.bg && (
          <>
            <ColorField label={t.bgSolid} value={cur.bg.color} onChange={(v) => patch({ bg: { ...cur.bg!, color: v } }, 'bxc')} />
            <Slider label={t.opacity} value={cur.bg.opacity} min={0.05} max={1} step={0.01} onChange={(v) => patch({ bg: { ...cur.bg!, opacity: v } }, 'bxo')} format={(v) => `${Math.round(v * 100)}%`} />
            <Slider label={t.textBoxPad} value={cur.bg.pad} min={0} max={1} step={0.01} onChange={(v) => patch({ bg: { ...cur.bg!, pad: v } }, 'bxp')} format={(v) => `${Math.round(v * 100)}%`} />
            <Slider label={t.textBoxRadius} value={cur.bg.radius} min={0} max={1} step={0.01} onChange={(v) => patch({ bg: { ...cur.bg!, radius: v } }, 'bxr')} format={(v) => `${Math.round(v * 100)}%`} />
          </>
        )}
      </Section>

      <LayerTiming cur={cur} patch={patch} />
    </div>
  );
}

/** When a layer shows and how it moves. Shared by text, shapes and emojis. */
export function LayerTiming({ cur, patch }: { cur: Caption; patch: Patch }) {
  const ed = useEditor();
  const { t } = useI18n();
  const D = selectionDuration(ed.edit);
  const [s, e] = layerWindow(cur, D);
  const whole = s <= 0 && e >= D;
  const num = (label: string, value: number, onChange: (v: number) => void, testid: string) => (
    <label className="flex flex-col gap-1 text-xs text-ink-2">
      {label}
      <input
        type="number"
        inputMode="decimal"
        step={0.05}
        min={0}
        max={round3(D)}
        value={round3(value)}
        data-testid={testid}
        onChange={(ev) => {
          const v = parseFloat(ev.target.value);
          if (Number.isFinite(v)) onChange(Math.max(0, Math.min(D, v)));
        }}
        className="ltr tabular h-10 w-24 rounded-xl border border-line bg-surface px-2 text-[16px]"
      />
    </label>
  );
  const animated = !!cur.animIn || !!cur.animLoop || !whole;
  return (
    <Section label={t.timing} testid="sec-timing" badge={animated}>
      <div className="flex flex-wrap items-end gap-2">
        {num(t.layerStart, s, (v) => patch({ start: v, end: Math.max(v + 0.1, e) >= D ? undefined : Math.max(v + 0.1, e) }, 'tstart'), 'layer-start')}
        {num(t.layerEnd, e, (v) => patch({ end: v >= D - 0.001 ? undefined : Math.max(s + 0.1, v) }, 'tend'), 'layer-end')}
        <Button size="sm" disabled={whole} onClick={() => patch({ start: undefined, end: undefined })} data-testid="layer-whole">
          {t.wholeDuration}
        </Button>
      </div>
      <Chips<AnimIn | 'none'>
        label={t.animIn}
        value={cur.animIn ?? 'none'}
        onChange={(v) => patch({ animIn: v === 'none' ? null : v })}
        options={(['none', ...ANIM_IN] as const).map((a) => ({ value: a, label: t[`anim_${a}`] }))}
        testid="anim-in"
      />
      {cur.animIn && <Toggle label={t.animOut} checked={!!cur.animOut} onChange={(v) => patch({ animOut: v })} />}
      <Chips<AnimLoop | 'none'>
        label={t.animLoop}
        value={cur.animLoop ?? 'none'}
        onChange={(v) => patch({ animLoop: v === 'none' ? null : v })}
        options={(['none', ...ANIM_LOOP] as const).map((a) => ({ value: a, label: t[`anim_${a}`] }))}
        testid="anim-loop"
      />
      <p className="text-xs text-mute">{t.timingNote}</p>
    </Section>
  );
}
