import { useEffect, useRef, useState } from 'react';
import { AudioLines, Download, Eraser, Film, MessageCircle, Pause, Play, Type } from 'lucide-react';
import { prefersReducedMotion, useSite } from '../context';
import { cx } from '../Chrome';
import { SectionHead } from './Section';

const ICONS = { video: Film, audio: AudioLines, text: Type, background: Eraser, preview: MessageCircle, export: Download } as const;
const STEP_MS = 4200;

export function Showcase() {
  const { c, lang } = useSite();
  const steps = c.showcase.steps;
  const [i, setI] = useState(0);
  const [auto, setAuto] = useState(true);
  const [visible, setVisible] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  // Autoplay only while on screen, never with reduced motion; the visitor can pause it.
  useEffect(() => {
    if (prefersReducedMotion()) setAuto(false);
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!auto || !visible) return;
    const t = setTimeout(() => setI((x) => (x + 1) % steps.length), STEP_MS);
    return () => clearTimeout(t);
  }, [auto, visible, i, steps.length]);

  const pick = (k: number) => {
    setI(k);
    setAuto(false);
  };
  const step = steps[i];

  return (
    <section id="showcase" className="relative py-24 sm:py-32" aria-labelledby="showcase-title" data-testid="showcase">
      <div className="safe-x mx-auto max-w-6xl">
        <SectionHead id="showcase-title" kicker={c.showcase.kicker} title={c.showcase.title} sub={c.showcase.sub} />
        <div ref={box} className="mt-12 grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[18rem_minmax(0,1fr)] lg:gap-10" data-reveal>
          <div className="flex min-w-0 flex-col gap-4">
            <div role="tablist" aria-label={c.showcase.kicker} className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
              {steps.map((s, k) => {
                const Icon = ICONS[s.id as keyof typeof ICONS];
                const active = k === i;
                return (
                  <button
                    key={s.id}
                    type="button"
                    role="tab"
                    id={`sc-tab-${s.id}`}
                    aria-selected={active}
                    aria-controls="sc-panel"
                    onClick={() => pick(k)}
                    className={cx(
                      'relative flex min-h-12 shrink-0 items-center gap-3 overflow-hidden rounded-2xl border px-4 text-start transition-colors',
                      active ? 'border-emerald/50 bg-emerald/10 text-ink' : 'border-line text-ink-2 hover:text-ink',
                    )}
                    data-testid={`showcase-${s.id}`}
                  >
                    <Icon size={18} className={active ? 'text-emerald' : ''} aria-hidden="true" />
                    <span className="whitespace-nowrap font-medium">{s.label}</span>
                    {active && auto && visible && <span key={i} className="showcase-progress absolute inset-x-0 bottom-0 h-0.5 origin-left bg-emerald rtl:origin-right" style={{ animationDuration: `${STEP_MS}ms` }} />}
                  </button>
                );
              })}
            </div>
            <p className="min-h-[4.5rem] leading-relaxed text-ink-2" aria-live="polite">
              {step.text}
            </p>
            <button type="button" onClick={() => setAuto((a) => !a)} className="inline-flex min-h-11 w-fit items-center gap-2 rounded-full border border-line px-4 text-sm text-ink-2 hover:text-ink" data-testid="showcase-toggle">
              {auto ? <Pause size={15} /> : <Play size={15} />} {auto ? c.showcase.pause : c.showcase.play}
            </button>
          </div>

          <div className="relative">
            <div aria-hidden="true" className="absolute -inset-3 -z-10 rounded-[40px] sm:-inset-6 bg-[radial-gradient(60%_60%_at_50%_50%,rgb(47_224_160/0.18),transparent)] blur-2xl" />
            <div className="overflow-hidden rounded-[22px] border border-line bg-[#0b100e] shadow-[0_40px_100px_-40px_rgb(0_0_0/0.9)]">
              <div className="ltr flex items-center gap-2 border-b border-white/5 px-4 py-3">
                <span className="h-3 w-3 rounded-full bg-[#ff5f57]/80" />
                <span className="h-3 w-3 rounded-full bg-[#febc2e]/80" />
                <span className="h-3 w-3 rounded-full bg-[#28c840]/80" />
                <span className="mx-auto rounded-full bg-white/5 px-4 py-1 text-xs text-white/50">radda · /studio</span>
              </div>
              <div id="sc-panel" role="tabpanel" aria-labelledby={`sc-tab-${step.id}`} className="relative aspect-[16/10] bg-[#070a09]">
                {steps.map((s, k) => (
                  <img
                    key={s.id}
                    src={`/showcase/${lang}-${s.id}.webp`}
                    srcSet={`/showcase/${lang}-${s.id}-640.webp 640w, /showcase/${lang}-${s.id}.webp 1280w`}
                    sizes="(min-width: 1024px) 720px, 100vw"
                    alt={c.showcase.alt + s.label}
                    width={1280}
                    height={800}
                    // Far below the first screen: never competes with the page's own CSS and fonts.
                    loading="lazy"
                    decoding="async"
                    aria-hidden={k !== i}
                    className={cx('absolute inset-0 h-full w-full object-cover transition-[opacity,transform] duration-700 ease-out-soft', k === i ? 'scale-100 opacity-100' : 'scale-[1.015] opacity-0')}
                    data-testid={k === i ? 'showcase-image' : undefined}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
