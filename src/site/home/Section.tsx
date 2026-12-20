import { cx } from '../Chrome';

/** Section heading: a quiet kicker line, a display title and an optional lead. */
export function SectionHead({ id, kicker, title, sub, center = true, className }: { id: string; kicker: string; title: string; sub?: string; center?: boolean; className?: string }) {
  return (
    <header className={cx('flex max-w-3xl flex-col gap-4', center && 'mx-auto items-center text-center', className)} data-reveal>
      <p className="flex items-center gap-2.5 font-display text-sm font-semibold tracking-wide text-emerald">
        <span aria-hidden="true" className="h-px w-6 bg-emerald/60" />
        {kicker}
      </p>
      <h2 id={id} className="display text-[clamp(2rem,4.6vw,3.4rem)] font-bold text-balance">
        {title}
      </h2>
      {sub && <p className="max-w-2xl text-lg leading-relaxed text-ink-2">{sub}</p>}
    </header>
  );
}
