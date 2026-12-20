import { useEffect, useRef } from 'react';
import { Copy, Trash2 } from 'lucide-react';
import { useEditor } from '../state/editor';
import { useI18n, type Strings } from '../i18n';
import { newId } from '../lib/storage';
import { duplicateCaption } from '../lib/layers';
import { LINE_SHAPES, SHAPE_ASPECT, SHAPES, traceShape } from '../lib/shapes';
import type { Caption, ShapeKind } from '../lib/types';
import { Button, ColorField, Field, Slider } from './ui';
import { LayerTiming } from './TextStyle';

export const REACTIONS = ['😂', '🤣', '😭', '😍', '😡', '😮', '😎', '🤔', '🤡', '💀', '🔥', '👍', '👏', '🙏', '💯', '❤️', '💔', '🎉', '🎂', '⭐', '✨', '💥', '❓', '❗'];

export const shapeName = (t: Strings, s: ShapeKind) => t[`shape_${s}` as keyof Strings] as string;

export function makeShape(shape: ShapeKind, existing: number): Caption {
  const k = (existing % 5) * 0.04;
  return { id: newId(), kind: 'shape', shape, text: '', x: 0.5 + k, y: 0.5 + k, size: 0.24, color: '#3ee0a6', strokeColor: '#1f2421', stroke: 0.3, rotation: 0, opacity: 1 };
}
export function makeEmoji(emoji: string, existing: number): Caption {
  const k = (existing % 5) * 0.04;
  return { id: newId(), kind: 'emoji', text: emoji, x: 0.72 - k, y: 0.3 + k, size: 0.18, color: '#ffffff', strokeColor: '#1f2421', stroke: 0, rotation: 0, opacity: 1 };
}

/** Shape preview drawn with the same geometry as the sticker itself. */
function ShapeIcon({ shape }: { shape: ShapeKind }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = c.height = 40 * dpr;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 20 * dpr, 20 * dpr);
    const h = Math.min(26, 34 / SHAPE_ASPECT[shape]);
    traceShape(ctx, shape, h * SHAPE_ASPECT[shape], h);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (LINE_SHAPES.includes(shape)) {
      ctx.strokeStyle = '#3ee0a6';
      ctx.lineWidth = 3;
    } else {
      ctx.fillStyle = '#3ee0a6';
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.lineWidth = 1.5;
    }
    ctx.stroke();
  }, [shape]);
  return <canvas ref={ref} className="h-10 w-10" aria-hidden />;
}

/** Elements tool: original shapes, emojis and reactions; each one is a layer with full transform controls. */
export function ElementsPanel({ selected, setSelected }: { selected: string | null; setSelected: (id: string | null) => void }) {
  const ed = useEditor();
  const { t } = useI18n();
  const caps = ed.edit.captions;
  const cur = caps.find((c) => c.id === selected && (c.kind === 'shape' || c.kind === 'emoji')) ?? null;
  const add = (c: Caption) => {
    ed.setEdit((e) => ({ ...e, captions: [...e.captions, c] }));
    setSelected(c.id);
  };
  const patch = (p: Partial<Caption>, key?: string) => cur && ed.setEdit((e) => ({ ...e, captions: e.captions.map((c) => (c.id === cur.id ? { ...c, ...p } : c)) }), key ? `${key}-${cur.id}` : undefined);

  return (
    <div className="flex flex-col gap-5">
      <Field label={t.shapes}>
        <div className="grid grid-cols-5 gap-1.5">
          {SHAPES.map((s) => (
            <button
              key={s}
              type="button"
              title={shapeName(t, s)}
              aria-label={shapeName(t, s)}
              onClick={() => add(makeShape(s, caps.length))}
              data-testid={`add-shape-${s}`}
              className="flex min-h-12 items-center justify-center rounded-xl bg-paper-2 hover:bg-line"
            >
              <ShapeIcon shape={s} />
            </button>
          ))}
        </div>
      </Field>
      <Field label={t.emojis}>
        <div className="grid grid-cols-6 gap-1.5">
          {REACTIONS.map((e) => (
            <button key={e} type="button" aria-label={e} onClick={() => add(makeEmoji(e, caps.length))} data-testid={`add-emoji-${e}`} className="flex min-h-11 items-center justify-center rounded-xl bg-paper-2 text-2xl hover:bg-line">
              {e}
            </button>
          ))}
        </div>
        <p className="text-xs text-mute">{t.emojiHint}</p>
      </Field>

      {cur && (
        <Field label={t.elementProps}>
          <div className="flex items-center gap-2 text-sm font-bold" data-testid="element-props">
            {cur.kind === 'emoji' ? <span className="text-2xl">{cur.text}</span> : <ShapeIcon shape={cur.shape!} />}
            {cur.kind === 'shape' ? shapeName(t, cur.shape!) : ''}
          </div>
          {cur.kind === 'shape' && (
            <>
              <ColorField label={LINE_SHAPES.includes(cur.shape!) ? t.textColor : t.fillColor} value={cur.color} onChange={(v) => patch({ color: v }, 'el-c')} />
              {!LINE_SHAPES.includes(cur.shape!) && <ColorField label={t.strokeColor} value={cur.strokeColor} onChange={(v) => patch({ strokeColor: v }, 'el-sc')} />}
              <Slider label={t.strokeWidth} value={cur.stroke} min={0} max={1} step={0.01} onChange={(v) => patch({ stroke: v }, 'el-sw')} format={(v) => `${Math.round(v * 100)}%`} />
            </>
          )}
          <Slider label={t.textSize} value={cur.size} min={0.03} max={0.5} step={0.005} onChange={(v) => patch({ size: v }, 'el-s')} format={(v) => `${Math.round(v * 512)}px`} />
          <Slider label={t.rotation} value={cur.rotation ?? 0} min={-180} max={180} step={1} onChange={(v) => patch({ rotation: v }, 'el-r')} format={(v) => `${Math.round(v)}°`} />
          <Slider label={t.opacity} value={cur.opacity ?? 1} min={0} max={1} step={0.01} onChange={(v) => patch({ opacity: v }, 'el-o')} format={(v) => `${Math.round(v * 100)}%`} />
          <LayerTiming cur={cur} patch={(p, k) => patch(p, k)} />
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() => {
                const id = newId();
                ed.setEdit((e) => ({ ...e, captions: duplicateCaption(e.captions, cur.id, id) }));
                setSelected(id);
              }}
            >
              <Copy size={16} /> {t.duplicate}
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                ed.setEdit((e) => ({ ...e, captions: e.captions.filter((c) => c.id !== cur.id) }));
                setSelected(null);
              }}
              data-testid="element-remove"
            >
              <Trash2 size={16} /> {t.removeCaption}
            </Button>
          </div>
        </Field>
      )}
      <p className="text-xs text-mute">{t.layerHint}</p>
    </div>
  );
}
