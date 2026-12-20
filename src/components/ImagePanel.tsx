import { Crop, FlipHorizontal2, FlipVertical2, RotateCcw, RotateCw, Undo2, X } from 'lucide-react';
import { useEditor } from '../state/editor';
import { useI18n } from '../i18n';
import { Button, Field, Segmented, Slider, cx } from './ui';

/** Media tool: placement of the picture/video (fit, zoom, rotation, flips, opacity) and crop. */
export function ImagePanel({ onCrop }: { onCrop: () => void }) {
  const ed = useEditor();
  const { t } = useI18n();
  const { edit, source } = ed;
  const tr = edit.transform;
  const set = (patch: Partial<typeof tr>, key?: string) => ed.setEdit((e) => ({ ...e, transform: { ...e.transform, ...patch } }), key);

  return (
    <div className="flex flex-col gap-5">
      <Field label={t.tabImage}>
        <Segmented label={t.fit} value={edit.fit} onChange={(v) => ed.setEdit((e) => ({ ...e, fit: v }))} options={[{ value: 'fit', label: t.fit }, { value: 'fill', label: t.fill }]} />
        <Slider label={t.zoom} value={tr.scale} min={0.1} max={5} step={0.01} onChange={(v) => set({ scale: v }, 'zoom')} format={(v) => `${Math.round(v * 100)}%`} />
        <Slider label={t.rotate} value={tr.rotation} min={-180} max={180} step={1} onChange={(v) => set({ rotation: v }, 'rot')} format={(v) => `${v}°`} />
        <div className="grid grid-cols-4 gap-2">
          <Button size="sm" aria-label={`${t.rotate} -90°`} title={`${t.rotate} -90°`} onClick={() => set({ rotation: ((tr.rotation - 90 + 540) % 360) - 180 })}>
            <RotateCcw size={18} />
          </Button>
          <Button size="sm" aria-label={`${t.rotate} +90°`} title={`${t.rotate} +90°`} onClick={() => set({ rotation: ((tr.rotation + 90 + 540) % 360) - 180 })}>
            <RotateCw size={18} />
          </Button>
          <Button size="sm" aria-label={t.flipH} title={t.flipH} aria-pressed={tr.flipH} className={cx(tr.flipH && 'bg-mint-soft ring-2 ring-mint-2')} onClick={() => set({ flipH: !tr.flipH })}>
            <FlipHorizontal2 size={18} />
          </Button>
          <Button size="sm" aria-label={t.flipV} title={t.flipV} aria-pressed={tr.flipV} className={cx(tr.flipV && 'bg-mint-soft ring-2 ring-mint-2')} onClick={() => set({ flipV: !tr.flipV })}>
            <FlipVertical2 size={18} />
          </Button>
        </div>
        <Slider label={t.opacity} value={edit.opacity} min={0} max={1} step={0.01} onChange={(v) => ed.setEdit((e) => ({ ...e, opacity: v }), 'opacity')} format={(v) => `${Math.round(v * 100)}%`} />
        <Button size="sm" variant="ghost" onClick={ed.resetTransform}>
          <Undo2 size={16} /> {t.reset}
        </Button>
      </Field>

      <Field label={t.crop}>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={onCrop} data-testid="crop-start">
            <Crop size={16} /> {t.cropStart}
          </Button>
          {edit.crop && (
            <>
              <span className="text-sm text-mint-2" data-testid="crop-active">
                {t.cropActive}
              </span>
              <Button size="sm" variant="ghost" onClick={() => ed.setEdit((e) => ({ ...e, crop: null }))} data-testid="crop-clear">
                <X size={16} /> {t.cropReset}
              </Button>
            </>
          )}
        </div>
      </Field>
      {source?.hasAlpha && <p className="text-xs text-mute">PNG ✓ alpha</p>}
    </div>
  );
}
