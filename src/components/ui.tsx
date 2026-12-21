import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'soft' | 'danger' | 'dark'; size?: 'sm' | 'md' | 'lg' };

export function Button({ variant = 'soft', size = 'md', className, ...p }: BtnProps) {
  return (
    <button
      type="button"
      {...p}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-2xl font-bold transition-[background,transform,opacity] active:scale-[0.97] disabled:opacity-45 disabled:pointer-events-none select-none',
        size === 'sm' && 'min-h-10 px-3 text-sm',
        size === 'md' && 'min-h-11 px-4 text-[15px]',
        size === 'lg' && 'min-h-14 px-6 text-lg',
        variant === 'primary' && 'bg-mint text-on-mint hover:bg-mint-2 shadow-[0_6px_20px_-8px_rgba(34,201,141,0.8)]',
        variant === 'soft' && 'bg-paper-2 text-ink hover:bg-line',
        variant === 'ghost' && 'bg-transparent text-ink hover:bg-paper-2',
        variant === 'danger' && 'bg-danger/10 text-danger hover:bg-danger/20',
        variant === 'dark' && 'bg-stage-2 text-white hover:bg-black',
        className,
      )}
    />
  );
}

export function IconButton({ label, children, active, className, dark, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean; dark?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      {...p}
      className={cx(
        'inline-flex h-11 min-w-11 items-center justify-center rounded-2xl transition-colors disabled:opacity-40 disabled:pointer-events-none',
        dark ? 'text-white hover:bg-surface/10' : 'text-ink hover:bg-paper-2',
        active && (dark ? 'bg-surface/15' : 'bg-mint-soft text-ink'),
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  format,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between text-sm">
        <label htmlFor={id} className="font-medium text-ink-2">
          {label}
        </label>
        <span className="ltr tabular text-mute">{format ? format(value) : value}</span>
      </div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} className="w-full" />
    </div>
  );
}

export function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-3">
      <label htmlFor={id} className="flex flex-col text-[15px] font-medium">
        {label}
        {hint && <span className="text-xs font-normal text-mute">{hint}</span>}
      </label>
      <button
        id={id}
        role="switch"
        aria-checked={checked}
        type="button"
        onClick={() => onChange(!checked)}
        className={cx('relative h-8 w-14 shrink-0 rounded-full transition-colors', checked ? 'bg-mint-2' : 'bg-line')}
      >
        <span className={cx('absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-[inset-inline-start]', checked ? 'start-7' : 'start-1')} />
      </button>
    </div>
  );
}

export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const id = useId();
  const swatches = ['#ffffff', '#1f2421', '#3ee0a6', '#ffd43b', '#ff6b6b', '#4dabf7'];
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-ink-2">
        {label}
      </label>
      <div className="flex flex-wrap items-center gap-1.5">
        {swatches.map((s) => (
          <button
            key={s}
            type="button"
            aria-label={`${label} ${s}`}
            onClick={() => onChange(s)}
            className={cx('h-9 w-9 rounded-xl border-2', value.toLowerCase() === s ? 'border-mint-2 ring-2 ring-mint-2/40' : 'border-line')}
            style={{ background: s }}
          />
        ))}
        <input id={id} type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} />
      </div>
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-2xl bg-paper-2 p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx('min-h-10 flex-1 rounded-xl px-3 text-sm font-bold transition-colors', value === o.value ? 'bg-surface text-ink shadow-sm ring-1 ring-mint-2/60' : 'text-ink-2 hover:text-ink')}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Dialog with a fixed header and exactly one scrolling body.
 *
 * The dialog itself never scrolls (`overflow: clip`, see `.modal` in index.css): focusing an element
 * whose containing block is the dialog could otherwise scroll the whole sheet, pushing the header
 * out of view and leaving a blank area below the body. The body is a shrinkable flex child with a
 * viewport-aware maximum height (mobile keyboard and safe areas) and natural height for short
 * content. `step` resets only the body's scroll when the content moves to a new step; within a step
 * the reader's position is kept.
 */
export function Modal({ open, onClose, title, children, wide, closeLabel, step, testid }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean; closeLabel: string; step?: string | number; testid?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  // The visible viewport shrinks under an on-screen keyboard (dvh does not on iOS): follow it.
  useEffect(() => {
    const d = ref.current;
    const vv = window.visualViewport;
    if (!open || !d || !vv) return;
    const set = () => d.style.setProperty('--vvh', `${Math.round(vv.height)}px`);
    set();
    vv.addEventListener('resize', set);
    return () => vv.removeEventListener('resize', set);
  }, [open]);
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [step]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-label={title}
      data-testid={testid}
      className={cx('modal m-auto w-[calc(100%-1.5rem)] rounded-3xl bg-paper p-0 text-ink shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-[2px]', wide ? 'max-w-3xl' : 'max-w-lg')}
    >
      {open && (
        <div className="rise flex max-h-[inherit] flex-col">
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-5 py-3" data-modal-head>
            <h2 className="text-lg font-extrabold">{title}</h2>
            <IconButton label={closeLabel} onClick={onClose}>
              <X size={20} />
            </IconButton>
          </div>
          <div ref={body} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4" data-modal-body>
            {children}
          </div>
        </div>
      )}
    </dialog>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="text-xs font-bold uppercase tracking-wide text-mute">{label}</div>
      {children}
    </div>
  );
}

/** Collapsible group of controls (native <details>: keyboard and screen-reader friendly). */
export function Section({ label, children, open, testid, badge }: { label: string; children: ReactNode; open?: boolean; testid?: string; badge?: boolean }) {
  return (
    <details className="group rounded-2xl border border-line bg-paper-2/40" open={open} data-testid={testid}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-sm font-bold [&::-webkit-details-marker]:hidden">
        <span className="text-mute transition-transform group-open:rotate-90 rtl:-scale-x-100" aria-hidden>
          ›
        </span>
        {label}
        {badge && <span className="ms-auto h-2 w-2 rounded-full bg-mint-2" aria-hidden />}
      </summary>
      <div className="flex flex-col gap-3 px-3 pb-3">{children}</div>
    </details>
  );
}
