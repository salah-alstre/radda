import { useEffect, useRef } from 'react';
import { TextStyleControls } from './TextStyle';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  Lock,
  Plus,
  Trash2,
  Unlock,
} from 'lucide-react';
import { useEditor } from '../state/editor';
import { shapeName } from './ElementsPanel';
import { useI18n } from '../i18n';
import { newId } from '../lib/storage';
import { alignCentre, captionLayout, duplicateCaption, reorder, type Align } from '../lib/layers';
import { OUTPUT_SIZE, type Caption } from '../lib/types';
import { Button, Field, IconButton, Slider, cx } from './ui';

/** Ask the text panel to focus the editor of a caption (double-click / Enter on the canvas). */
/** A new text layer with readable defaults (bottom first, then top). */
export function makeCaption(lang: string, existing: number): Caption {
  return {
    id: newId(),
    text: lang === 'ar' ? 'ضحكتني!' : 'LOL!',
    x: 0.5,
    y: existing ? 0.15 : 0.86,
    size: 0.12,
    color: '#ffffff',
    strokeColor: '#1f2421',
    stroke: 0.22,
    rotation: 0,
  };
}

const EDIT_CAPTION_EVENT = 'radda:edit-caption';
let pendingEdit: string | null = null;
export function requestCaptionEdit(id: string) {
  // Kept until a mounted panel takes it, in case the Text tab is only being opened now.
  pendingEdit = id;
  window.dispatchEvent(new CustomEvent(EDIT_CAPTION_EVENT, { detail: id }));
}

export function TextPanel({ selected, setSelected }: { selected: string | null; setSelected: (id: string | null) => void }) {
  const ed = useEditor();
  const { t, lang } = useI18n();
  const caps = ed.edit.captions;
  const texts = caps.filter((c) => (c.kind ?? 'text') === 'text');
  const cur = texts.find((c) => c.id === selected) ?? texts[texts.length - 1] ?? null;
  const textRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const take = (id: string) => {
      pendingEdit = null;
      setSelected(id);
      requestAnimationFrame(() => {
        textRef.current?.focus();
        textRef.current?.select();
      });
    };
    const h = (e: Event) => take((e as CustomEvent<string>).detail);
    if (pendingEdit) take(pendingEdit);
    window.addEventListener(EDIT_CAPTION_EVENT, h);
    return () => window.removeEventListener(EDIT_CAPTION_EVENT, h);
  }, [setSelected]);

  const add = () => {
    const c = makeCaption(lang, caps.length);
    ed.setEdit((e) => ({ ...e, captions: [...e.captions, c] }));
    setSelected(c.id);
  };
  const patchId = (id: string, p: Partial<Caption>, key?: string) =>
    ed.setEdit(
      (e) => ({
        ...e,
        captions: e.captions.map((c) => (c.id === id ? { ...c, ...p } : c)),
      }),
      key ? `${key}-${id}` : undefined,
    );
  const patch = (p: Partial<Caption>, key?: string) => cur && patchId(cur.id, p, key);
  const align = (how: Align) => cur && !cur.locked && patch(alignCentre(captionLayout.get(cur.id), cur, how, OUTPUT_SIZE));

  return (
    <div className="flex flex-col gap-4">
      <Button size="sm" variant="primary" onClick={add} data-testid="add-caption" className="self-start">
        <Plus size={16} /> {t.addCaption}
      </Button>
      {caps.length > 0 && (
        <Field label={t.layers}>
          <LayerList selected={cur?.id ?? null} setSelected={setSelected} />
        </Field>
      )}
      {cur && (
        <Field label={t.tabText}>
          <textarea
            ref={textRef}
            value={cur.text}
            dir="auto"
            rows={2}
            placeholder={t.captionPlaceholder}
            aria-label={t.captionPlaceholder}
            data-testid="caption-input"
            onChange={(e) => patch({ text: e.target.value }, 'text')}
            className="w-full resize-none rounded-2xl border border-line bg-surface px-3 py-2 text-lg font-bold"
          />
          <Slider label={t.textSize} value={cur.size} min={0.03} max={0.5} step={0.005} onChange={(v) => patch({ size: v }, 'size')} format={(v) => `${Math.round(v * 512)}px`} />
          <Slider label={t.opacity} value={cur.opacity ?? 1} min={0} max={1} step={0.01} onChange={(v) => patch({ opacity: v }, 'opacity')} format={(v) => `${Math.round(v * 100)}%`} />
          <Slider label={t.rotation} value={cur.rotation ?? 0} min={-180} max={180} step={1} onChange={(v) => patch({ rotation: v }, 'rot')} format={(v) => `${Math.round(v)}°`} />
          <TextStyleControls
            cur={cur}
            patch={patch}
            canvasAlign={
              <div className="flex flex-col gap-1">
                <span className="text-sm font-medium text-ink-2">{t.positionOnCanvas}</span>
                {/* Physical directions: the canvas is the same in Arabic and English. */}
                <div className="ltr flex flex-wrap gap-1" data-testid="align-tools">
                  {(
                    [
                      ['left', t.alignLeft, <AlignStartVertical size={16} key="l" />],
                      ['hcenter', t.alignHCenter, <AlignCenterVertical size={16} key="hc" />],
                      ['right', t.alignRight, <AlignEndVertical size={16} key="r" />],
                      ['top', t.alignTop, <AlignStartHorizontal size={16} key="t" />],
                      ['vcenter', t.alignVCenter, <AlignCenterHorizontal size={16} key="vc" />],
                      ['bottom', t.alignBottom, <AlignEndHorizontal size={16} key="b" />],
                    ] as const
                  ).map(([how, label, icon]) => (
                    <IconButton key={how} label={label} disabled={!!cur.locked} onClick={() => align(how)} data-testid={`align-${how}`}>
                      {icon}
                    </IconButton>
                  ))}
                </div>
              </div>
            }
          />
          <p className="text-xs text-mute">{t.layerHint}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() => {
                const id = newId();
                ed.setEdit((e) => ({
                  ...e,
                  captions: duplicateCaption(e.captions, cur.id, id),
                }));
                setSelected(id);
              }}
              data-testid="caption-duplicate"
            >
              <Copy size={16} /> {t.duplicate}
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                ed.setEdit((e) => ({
                  ...e,
                  captions: e.captions.filter((c) => c.id !== cur.id),
                }));
                setSelected(null);
              }}
              data-testid="caption-remove"
            >
              <Trash2 size={16} /> {t.removeCaption}
            </Button>
          </div>
        </Field>
      )}
    </div>
  );
}

/** Text layers, topmost first: select, hide, lock, move forward/backward. */
export function LayerList({ selected, setSelected }: { selected: string | null; setSelected: (id: string | null) => void }) {
  const ed = useEditor();
  const { t } = useI18n();
  const caps = ed.edit.captions;
  const patchId = (id: string, p: Partial<Caption>) =>
    ed.setEdit((e) => ({
      ...e,
      captions: e.captions.map((c) => (c.id === id ? { ...c, ...p } : c)),
    }));
  const ordered = caps.map((c, i) => ({ c, i })).reverse();
  return (
    <ul className="flex flex-col gap-1" data-testid="layer-list">
      {ordered.map(({ c, i }) => (
        <li key={c.id} className={cx('flex items-center gap-1 rounded-xl p-1', selected === c.id ? 'bg-mint-soft ring-1 ring-mint-2' : 'bg-paper-2')} data-testid="layer-row" data-id={c.id}>
          <button type="button" className="min-h-10 min-w-0 flex-1 truncate px-2 text-start text-sm font-bold" aria-pressed={selected === c.id} onClick={() => setSelected(c.id)} dir="auto">
            <span className={cx(c.hidden && 'line-through opacity-60')}>{(c.kind === 'shape' ? shapeName(t, c.shape!) : c.text.trim()) || `#${i + 1}`}</span>
          </button>
          <IconButton label={c.hidden ? t.show : t.hide} onClick={() => patchId(c.id, { hidden: !c.hidden })} data-testid="layer-hide" aria-pressed={!!c.hidden}>
            {c.hidden ? <EyeOff size={16} /> : <Eye size={16} />}
          </IconButton>
          <IconButton label={c.locked ? t.unlock : t.lock} onClick={() => patchId(c.id, { locked: !c.locked })} data-testid="layer-lock" aria-pressed={!!c.locked}>
            {c.locked ? <Lock size={16} /> : <Unlock size={16} />}
          </IconButton>
          <IconButton
            label={t.bringForward}
            disabled={i === caps.length - 1}
            onClick={() =>
              ed.setEdit((e) => ({
                ...e,
                captions: reorder(e.captions, c.id, 1),
              }))
            }
            data-testid="layer-up"
          >
            <ArrowUp size={16} />
          </IconButton>
          <IconButton
            label={t.sendBackward}
            disabled={i === 0}
            onClick={() =>
              ed.setEdit((e) => ({
                ...e,
                captions: reorder(e.captions, c.id, -1),
              }))
            }
            data-testid="layer-down"
          >
            <ArrowDown size={16} />
          </IconButton>
        </li>
      ))}
    </ul>
  );
}

/** All layers of the sticker: text layers above the base picture/video. */
export function LayersPanel({ selected, setSelected, onAddText }: { selected: string | null; setSelected: (id: string | null) => void; onAddText: () => void }) {
  const ed = useEditor();
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-3" data-testid="layers-panel">
      <Button size="sm" variant="primary" onClick={onAddText} className="self-start">
        <Plus size={16} /> {t.addCaption}
      </Button>
      <LayerList selected={selected} setSelected={setSelected} />
      <div className="flex min-h-12 items-center gap-2 rounded-xl border border-dashed border-line px-3 text-sm text-ink-2" data-testid="layer-base">
        <Lock size={14} aria-hidden />{' '}
        <span className="truncate font-bold" dir="auto">
          {ed.source?.name}
        </span>
        <span className="ms-auto text-xs text-mute">{t.baseLayer}</span>
      </div>
      <p className="text-xs text-mute">{t.layerHint}</p>
    </div>
  );
}
