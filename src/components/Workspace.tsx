import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Grid2x2, Maximize, Minimize, Moon, Sun, ZoomIn, ZoomOut } from 'lucide-react';
import { useI18n } from '../i18n';
import type { Backdrop } from './Stage';
import { IconButton, cx } from './ui';

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 3;
const STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];

export function nextZoom(z: number, dir: 1 | -1) {
  if (dir > 0) return STEPS.find((s) => s > z + 1e-6) ?? ZOOM_MAX;
  return [...STEPS].reverse().find((s) => s < z - 1e-6) ?? ZOOM_MIN;
}

/**
 * The square sticker canvas scaled to fit the available space, times the view zoom.
 * View zoom only changes how big the preview is drawn on screen; the sticker itself is unchanged.
 */
export function CanvasViewport({ zoom, children, padding = 12 }: { zoom: number; children: ReactNode; padding?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fit = Math.max(120, Math.min(box.w, box.h) - padding * 2);
  const size = Math.round(fit * zoom);
  return (
    <div ref={ref} className="relative h-full w-full overflow-auto" data-testid="viewport" data-zoom={zoom}>
      <div className="flex h-max min-h-full w-max min-w-full items-center justify-center" style={{ padding }}>
        {box.w > 0 && <div style={{ width: size, height: size }}>{children}</div>}
      </div>
    </div>
  );
}

export function useFullscreen(target: React.RefObject<HTMLElement | null>) {
  const [on, setOn] = useState(false);
  // iPhone Safari has no element full screen: the button is not shown there.
  const supported = typeof document !== 'undefined' && !!document.fullscreenEnabled;
  useEffect(() => {
    const h = () => setOn(document.fullscreenElement === target.current && !!target.current);
    document.addEventListener('fullscreenchange', h);
    return () => document.removeEventListener('fullscreenchange', h);
  }, [target]);
  const toggle = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void target.current?.requestFullscreen?.().catch(() => undefined);
  };
  return { on, supported, toggle };
}

export function CanvasToolbar({
  zoom,
  setZoom,
  backdrop,
  setBackdrop,
  fullscreen,
  compact,
  children,
}: {
  zoom: number;
  setZoom: (z: number) => void;
  backdrop: Backdrop;
  setBackdrop: (b: Backdrop) => void;
  fullscreen?: ReturnType<typeof useFullscreen>;
  compact?: boolean;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const bgs: { id: Backdrop; label: string; icon: ReactNode }[] = [
    { id: 'checker', label: t.bgChecker, icon: <Grid2x2 size={17} /> },
    { id: 'dark', label: t.bgDark, icon: <Moon size={17} /> },
    { id: 'light', label: t.bgLight, icon: <Sun size={17} /> },
  ];
  return (
    <div className="flex flex-wrap items-center gap-1 text-white" data-testid="canvas-toolbar">
      {!compact && (
        <div className="ltr flex items-center rounded-2xl bg-stage-2 p-0.5">
          <IconButton dark label={t.zoomOut} onClick={() => setZoom(nextZoom(zoom, -1))} disabled={zoom <= ZOOM_MIN} data-testid="zoom-out">
            <ZoomOut size={18} />
          </IconButton>
          <span className="tabular w-12 text-center text-sm font-bold" data-testid="zoom-label">
            {Math.round(zoom * 100)}%
          </span>
          <IconButton dark label={t.zoomIn} onClick={() => setZoom(nextZoom(zoom, 1))} disabled={zoom >= ZOOM_MAX} data-testid="zoom-in">
            <ZoomIn size={18} />
          </IconButton>
          <button
            type="button"
            onClick={() => setZoom(1)}
            aria-pressed={zoom === 1}
            title={t.zoomFit}
            data-testid="zoom-fit"
            className={cx('h-10 rounded-xl px-3 text-sm font-bold', zoom === 1 ? 'text-mint' : 'text-white/80 hover:bg-white/10')}
          >
            {t.fitView}
          </button>
        </div>
      )}
      <div role="radiogroup" aria-label={t.previewBg} className="flex items-center rounded-2xl bg-stage-2 p-0.5">
        {bgs.map((b) => (
          <button
            key={b.id}
            type="button"
            role="radio"
            aria-checked={backdrop === b.id}
            aria-label={b.label}
            title={b.label}
            onClick={() => setBackdrop(b.id)}
            data-testid={`backdrop-${b.id}`}
            className={cx('flex h-10 w-10 items-center justify-center rounded-xl transition-colors', backdrop === b.id ? 'bg-white/15 text-mint' : 'text-white/70 hover:bg-white/10')}
          >
            {b.icon}
          </button>
        ))}
      </div>
      {fullscreen?.supported && (
        <IconButton dark label={fullscreen.on ? t.exitFullscreen : t.fullscreen} onClick={fullscreen.toggle} data-testid="fullscreen">
          {fullscreen.on ? <Minimize size={18} /> : <Maximize size={18} />}
        </IconButton>
      )}
      {children}
    </div>
  );
}
