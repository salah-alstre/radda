import { useEffect, useRef, useState } from 'react';
import { Layers, Plus } from 'lucide-react';
import { useEditor } from '../state/editor';
import { useI18n } from '../i18n';
import { TEMPLATES, templateCanvas, templateEdit, templateParts, templatePng, type Template } from '../lib/templates';
import { drawCaption } from '../lib/compose';
import { prepareFonts } from '../lib/fonts';
import { Button, Modal } from './ui';

/** Template art with its captions at rest, drawn by the same renderer as the sticker. */
function TemplateThumb({ tpl, lang }: { tpl: Template; lang: 'ar' | 'en' }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let live = true;
    const captions = tpl.captions(lang).map((c, i) => ({ ...c, id: `${tpl.id}-${i}` }));
    void prepareFonts({ captions }).then(() => {
      const c = ref.current;
      if (!live || !c) return;
      const N = 192;
      c.width = N;
      c.height = N;
      const ctx = c.getContext('2d')!;
      ctx.clearRect(0, 0, N, N);
      ctx.drawImage(templateCanvas(tpl), 0, 0, N, N);
      // Near the end of the 3 s sticker every timed caption has finished entering.
      for (const cap of captions) drawCaption(ctx, N, cap, { time: 2.6, duration: 3 });
    });
    return () => {
      live = false;
    };
  }, [tpl, lang]);
  return <canvas ref={ref} className="checker aspect-square w-full rounded-xl" aria-hidden />;
}

/** Open a template as a new project (art as the picture, captions and sounds editable). */
export async function startTemplate(ed: ReturnType<typeof useEditor>, tpl: Template, lang: 'ar' | 'en') {
  const png = await templatePng(tpl);
  const name = lang === 'ar' ? tpl.nameAr : tpl.nameEn;
  await ed.loadFile(new File([png], `${name}.png`, { type: 'image/png' }), `${name}.png`, (e) => templateEdit(tpl, lang, e));
}

export function TemplatesSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ed = useEditor();
  const { t, lang } = useI18n();
  const [busy, setBusy] = useState<string | null>(null);
  const L = lang === 'ar' ? 'ar' : 'en';

  const start = async (tpl: Template) => {
    setBusy(tpl.id);
    try {
      onClose();
      await startTemplate(ed, tpl, L);
    } finally {
      setBusy(null);
    }
  };
  const addToCurrent = (tpl: Template) => {
    ed.addParts(templateParts(tpl, L));
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title={t.templates} closeLabel={t.close} wide>
      <div className="flex flex-col gap-3" data-testid="templates">
        <p className="text-sm text-ink-2">{t.templatesHint}</p>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {TEMPLATES.map((tpl) => {
            const name = lang === 'ar' ? tpl.nameAr : tpl.nameEn;
            return (
              <li key={tpl.id} className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-2" data-testid={`template-${tpl.id}`}>
                <TemplateThumb tpl={tpl} lang={L} />
                <div className="text-center text-sm font-bold">{name}</div>
                <Button size="sm" variant="primary" onClick={() => start(tpl)} disabled={!!busy} data-testid="template-start" aria-label={`${t.templateStart}: ${name}`}>
                  <Plus size={16} /> {t.templateStart}
                </Button>
                {ed.source && (
                  <Button size="sm" variant="ghost" onClick={() => addToCurrent(tpl)} data-testid="template-add" aria-label={`${t.templateAdd}: ${name}`}>
                    <Layers size={16} /> {t.templateAdd}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-mute">{t.templatesNote}</p>
      </div>
    </Modal>
  );
}
