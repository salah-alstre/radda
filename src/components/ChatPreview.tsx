import { useEffect, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { useEditor } from '../state/editor';
import { useI18n } from '../i18n';
import { Modal, Segmented, cx } from './ui';
import { createScratch, drawComposition } from '../lib/compose';

/**
 * Approximation of how the sticker sits in a chat. The speaker is part of this
 * preview UI only and is never drawn into exported media.
 */
export function ChatPreview({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ed = useEditor();
  const { t } = useI18n();
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!open) return;
    const scratch = createScratch();
    const draw = () => {
      const c = canvasRef.current;
      if (!c || !ed.source) return;
      drawComposition(c.getContext('2d')!, c.width, ed.player.currentFrame(), ed.source.width, ed.source.height, ed.edit, {
        background: null,
        mask: ed.maskRef.current,
        scratch,
        time: ed.player.time,
      });
    };
    draw();
    const unsub = ed.player.subscribe(draw);
    return () => {
      unsub();
    };
  }, [open, ed.player, ed.source, ed.edit, ed.maskRef]);

  const dark = theme === 'dark';
  return (
    <Modal open={open} onClose={onClose} title={t.chatPreview} closeLabel={t.close}>
      <div className="flex flex-col gap-3">
        <Segmented label={t.chatPreview} value={theme} onChange={setTheme} options={[{ value: 'light', label: t.lightChat }, { value: 'dark', label: t.darkChat }]} />
        <div className={cx('flex min-h-80 flex-col justify-end gap-2 rounded-3xl p-4', dark ? 'bg-[#0b141a]' : 'bg-[#efeae2]')}>
          <div className={cx('max-w-[70%] self-start rounded-2xl px-3 py-2 text-sm', dark ? 'bg-[#202c33] text-white' : 'bg-white')}>😂😂</div>
          <div className="relative self-end">
            <canvas ref={canvasRef} width={320} height={320} className="h-44 w-44 sm:h-52 sm:w-52" aria-label={ed.source?.name} />
            <button
              type="button"
              onClick={() => ed.player.replay()}
              aria-label={t.speaker}
              data-testid="chat-speaker"
              className={cx('absolute bottom-1 end-1 flex h-11 w-11 items-center justify-center rounded-full shadow-lg', dark ? 'bg-[#202c33] text-white' : 'bg-white text-ink')}
            >
              <Volume2 size={20} />
            </button>
          </div>
        </div>
        <p className="text-sm text-ink-2">{t.tapSpeaker}</p>
        <p className="text-xs text-mute">{t.previewNote}</p>
      </div>
    </Modal>
  );
}
