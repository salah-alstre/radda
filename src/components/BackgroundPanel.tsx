import { useRef, type ReactNode } from 'react';
import { Eraser, Hand, ImagePlus, Paintbrush } from 'lucide-react';
import { useEditor } from '../state/editor';
import { useI18n } from '../i18n';
import type { BackgroundKind } from '../lib/types';
import { Button, ColorField, Field, Slider, cx } from './ui';
import type { Tool } from './Stage';

export interface BrushState {
  tool: Tool;
  setTool: (t: Tool) => void;
  brush: number;
  setBrush: (n: number) => void;
  hardness: number;
  setHardness: (n: number) => void;
}

/** Background tool: remove the background (automatic + manual brush) and choose what goes behind the sticker. */
export function BackgroundPanel({ brush, autoRemove }: { brush: BrushState; autoRemove?: ReactNode }) {
  const ed = useEditor();
  const { t } = useI18n();
  const { edit } = ed;
  const bg = edit.background;
  const fileRef = useRef<HTMLInputElement>(null);
  const setBg = (p: Partial<typeof bg>, key?: string) => ed.setEdit((e) => ({ ...e, background: { ...e.background, ...p } }), key);

  const tools: { id: Tool; label: string; icon: ReactNode }[] = [
    { id: 'move', label: t.move, icon: <Hand size={18} /> },
    { id: 'erase', label: t.erase, icon: <Eraser size={18} /> },
    { id: 'restore', label: t.restore, icon: <Paintbrush size={18} /> },
  ];
  const kinds: { id: BackgroundKind; label: string }[] = [
    { id: 'none', label: t.bgNone },
    { id: 'solid', label: t.bgSolid },
    { id: 'gradient', label: t.bgGradient },
    { id: 'blur', label: t.bgBlur },
    { id: 'image', label: t.bgImage },
  ];

  return (
    <div className="flex flex-col gap-5">
      {autoRemove}

      <Field label={t.manualErase}>
        <div role="radiogroup" aria-label={t.manualErase} className="grid grid-cols-3 gap-2">
          {tools.map((x) => (
            <button
              key={x.id}
              type="button"
              role="radio"
              aria-checked={brush.tool === x.id}
              onClick={() => brush.setTool(x.id)}
              data-testid={`tool-${x.id}`}
              className={cx(
                'flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-2xl text-xs font-bold',
                brush.tool === x.id ? 'bg-mint-soft text-ink ring-2 ring-mint-2' : 'bg-paper-2 hover:bg-line',
              )}
            >
              {x.icon}
              {x.label}
            </button>
          ))}
        </div>
        {brush.tool !== 'move' && (
          <>
            <Slider label={t.brushSize} value={brush.brush} min={4} max={80} step={1} onChange={brush.setBrush} format={(v) => `${v}px`} />
            <Slider label={t.hardness} value={brush.hardness} min={0} max={1} step={0.05} onChange={brush.setHardness} format={(v) => `${Math.round(v * 100)}%`} />
          </>
        )}
        <Button size="sm" variant="ghost" onClick={ed.clearMask} disabled={!ed.maskRef.current} data-testid="clear-mask">
          {t.clearMask}
        </Button>
      </Field>

      <Field label={t.bgKind}>
        <div role="radiogroup" aria-label={t.bgKind} className="grid grid-cols-5 gap-1 rounded-2xl bg-paper-2 p-1">
          {kinds.map((k) => (
            <button
              key={k.id}
              type="button"
              role="radio"
              aria-checked={bg.kind === k.id}
              onClick={() => (k.id === 'image' && !bg.image ? fileRef.current?.click() : setBg({ kind: k.id }))}
              data-testid={`bg-${k.id}`}
              className={cx('min-h-10 rounded-xl px-1 text-xs font-bold', bg.kind === k.id ? 'bg-surface text-ink shadow-sm ring-1 ring-mint-2/60' : 'text-ink-2 hover:text-ink')}
            >
              {k.label}
            </button>
          ))}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif"
          hidden
          data-testid="bg-image-input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) setBg({ kind: 'image', image: f });
          }}
        />
        {(bg.kind === 'solid' || bg.kind === 'gradient') && <ColorField label={t.bgSolid} value={bg.color} onChange={(v) => setBg({ color: v }, 'bg-c')} />}
        {bg.kind === 'gradient' && (
          <>
            <ColorField label={t.bgColor2} value={bg.color2} onChange={(v) => setBg({ color2: v }, 'bg-c2')} />
            <Slider label={t.bgAngle} value={bg.angle} min={0} max={360} step={1} onChange={(v) => setBg({ angle: v }, 'bg-a')} format={(v) => `${v}°`} />
          </>
        )}
        {bg.kind === 'image' && (
          <Button size="sm" onClick={() => fileRef.current?.click()}>
            <ImagePlus size={16} /> {t.bgPickImage}
          </Button>
        )}
        {bg.kind !== 'none' && <p className="text-xs text-mute">{t.bgOpaqueNote}</p>}
      </Field>

      {bg.kind === 'none' && (
        <Field label={t.matte}>
          <p className="text-sm text-mute">{t.matteHint}</p>
          <ColorField label={t.matte} value={edit.matte} onChange={(v) => ed.setEdit((e) => ({ ...e, matte: v }), 'matte')} />
        </Field>
      )}
    </div>
  );
}
