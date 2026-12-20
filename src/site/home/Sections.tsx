import { useId, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, ChevronDown, Download, HardDrive, ImagePlus, Lock, Plus, ShieldCheck, SlidersHorizontal, Volume2 } from 'lucide-react';
import { useSite } from '../context';
import { cx, PrimaryLink } from '../Chrome';
import { STUDIO, pathFor } from '../routes';
import { SectionHead } from './Section';
import { StickerGallery } from '../StickerGallery';
import { CatSticker, HeartSticker, LaughSticker, BubbleSticker } from '../art';

/* ───────── How it works ───────── */

function Screen({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative mx-auto aspect-[9/14] w-full max-w-[200px] overflow-hidden rounded-[26px] border border-white/10 bg-[#0f1714] p-3 shadow-[0_24px_60px_-30px_rgb(0_0_0/0.9)]" aria-hidden="true">
      {children}
    </div>
  );
}

function StepArt({ k }: { k: number }) {
  const { lang } = useSite();
  if (k === 0)
    return (
      <Screen>
        <div className="mb-2 flex items-center gap-1.5 text-[10px] text-white/60">
          <ImagePlus size={12} /> {lang === 'ar' ? 'المعرض' : 'Gallery'}
        </div>
        <div className="grid grid-cols-3 gap-1">
          {['#3c6e8f', '#8a4b2a', '#7c5cff', '#2f6b33', '#c94f6d', '#b8860b', '#1f6f8b', '#5b4b8a', '#3f7d3a'].map((col, i) => (
            <span key={i} className="relative aspect-square rounded-md" style={{ background: `linear-gradient(160deg, ${col}, #0b0f0e)` }}>
              {i === 4 && <span className="step-pick absolute inset-0 grid place-items-center rounded-md ring-2 ring-emerald"><Check size={14} className="text-white" /></span>}
            </span>
          ))}
        </div>
      </Screen>
    );
  if (k === 1)
    return (
      <Screen>
        <div className="relative mx-auto mt-2 aspect-square w-[78%] rounded-xl bg-[conic-gradient(#2a312e_25%,#1a201e_0_50%,#2a312e_0_75%,#1a201e_0)] [background-size:12px_12px]">
          <span className="absolute inset-[12%]">
            <LaughSticker />
          </span>
          <span className="step-caption absolute inset-x-0 top-1 text-center font-display text-sm font-black text-sun [paint-order:stroke] [-webkit-text-stroke:3px_#1a1f1d]">{lang === 'ar' ? 'هاها' : 'HAHA'}</span>
        </div>
        <div className="mt-3 flex flex-col gap-2">
          {[64, 38, 80].map((w, i) => (
            <span key={i} className="relative h-1 rounded-full bg-white/10">
              <span className="absolute inset-y-0 start-0 rounded-full bg-emerald" style={{ width: `${w}%` }} />
            </span>
          ))}
        </div>
        <div className="mt-3 flex items-center gap-1.5 text-[10px] text-white/60">
          <SlidersHorizontal size={11} /> <Volume2 size={11} />
        </div>
      </Screen>
    );
  if (k === 2)
    return (
      <Screen>
        <div className="flex h-full flex-col items-center justify-center gap-3">
          <span className="step-ring relative grid h-20 w-20 place-items-center rounded-full">
            <span className="w-12">
              <BubbleSticker />
            </span>
          </span>
          <span className="ltr flex w-full items-center gap-2 rounded-xl bg-white/5 p-2 text-[10px] text-white/80">
            <Download size={12} className="text-emerald" /> radda.mp4 <span className="ms-auto text-white/40">MP4</span>
          </span>
        </div>
      </Screen>
    );
  return (
    <Screen>
      <div className="flex h-full flex-col justify-end gap-2">
        <div className="flex items-center gap-2 rounded-xl bg-white/5 p-2">
          <span className="grid h-8 w-8 place-items-center rounded-lg border border-dashed border-white/30 text-white/70">
            <Plus size={14} />
          </span>
          <span className="text-[10px] text-white/80">{lang === 'ar' ? 'إنشاء' : 'Create'}</span>
          <span className="ms-auto w-8">
            <CatSticker />
          </span>
        </div>
        <div className="step-sound flex items-center gap-2 rounded-xl border border-emerald/40 bg-emerald/10 p-2 text-[10px] text-white">
          <Volume2 size={12} className="text-emerald" /> {lang === 'ar' ? 'الصوت الأصلي' : 'Original sound'}
        </div>
      </div>
    </Screen>
  );
}

export function HowItWorks() {
  const { c } = useSite();
  return (
    <section id="how" className="relative overflow-hidden py-24 sm:py-32" aria-labelledby="how-title" data-anim data-testid="how">
      <div aria-hidden="true" className="absolute inset-x-0 top-0 -z-10 h-full bg-[radial-gradient(50%_40%_at_50%_0%,rgb(47_224_160/0.08),transparent)]" />
      <div className="safe-x mx-auto max-w-6xl">
        <SectionHead id="how-title" kicker={c.how.kicker} title={c.how.title} />
        <ol className="relative mt-16 grid gap-10 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
          <span aria-hidden="true" className="how-line absolute inset-x-[12%] top-[calc(100px+3.5rem)] hidden h-px bg-gradient-to-l from-transparent via-emerald/50 to-transparent lg:block" />
          {c.how.steps.map((s, k) => (
            <li key={s.title} className="relative flex flex-col items-center gap-5 text-center" data-reveal style={{ '--stagger': k } as React.CSSProperties}>
              <StepArt k={k} />
              <span className="grid h-9 w-9 place-items-center rounded-full border border-emerald/50 bg-bg font-display font-bold text-emerald">{k + 1}</span>
              <div>
                <h3 className="display text-lg font-semibold">{s.title}</h3>
                <p className="mt-2 leading-relaxed text-ink-2">{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="mx-auto mt-12 max-w-2xl text-center text-sm text-mute" data-testid="how-note">
          {c.how.note}
        </p>
      </div>
    </section>
  );
}

/* ───────── Playground ───────── */

export function Playground() {
  const { c } = useSite();
  return (
    <section id="playground" className="relative py-24 sm:py-32" aria-labelledby="playground-title" data-anim data-testid="playground">
      <div className="safe-x mx-auto max-w-6xl">
        <SectionHead id="playground-title" kicker={c.playground.kicker} title={c.playground.title} sub={c.playground.sub} />
        <div className="mt-12" data-reveal>
          <StickerGallery />
        </div>
      </div>
    </section>
  );
}

/* ───────── Free forever ───────── */

export function Free() {
  const { c } = useSite();
  return (
    <section className="relative py-24 sm:py-32" aria-labelledby="free-title" data-testid="free">
      <div className="safe-x mx-auto max-w-6xl">
        <div className="grain relative isolate overflow-hidden rounded-[36px] border border-emerald/25 bg-[linear-gradient(140deg,#0e2a20,#08130f_55%,#0b1a14)] px-6 py-14 sm:px-14 sm:py-20" data-reveal>
          <span aria-hidden="true" className="free-zero pointer-events-none absolute -bottom-16 end-[-2rem] -z-10 select-none font-display text-[18rem] font-black leading-none text-transparent sm:text-[26rem]">
            0
          </span>
          <p className="flex items-center gap-2.5 font-display text-sm font-semibold text-emerald-bright">
            <span aria-hidden="true" className="h-px w-6 bg-emerald-bright/60" />
            {c.free.kicker}
          </p>
          <h2 id="free-title" className="display mt-4 max-w-2xl text-[clamp(2.2rem,5.4vw,4rem)] font-bold text-white">
            {c.free.title}
          </h2>
          <p className="mt-5 max-w-xl text-lg text-white/75">{c.free.text}</p>
          <ul className="mt-10 flex max-w-3xl flex-wrap gap-3">
            {c.free.points.map((p, k) => (
              <li key={p} className="flex min-h-11 items-center gap-2.5 rounded-full border border-white/12 bg-white/5 px-4 text-white" data-reveal style={{ '--stagger': k } as React.CSSProperties}>
                <span className="grid h-6 w-6 place-items-center rounded-full bg-emerald-bright text-on-emerald">
                  <Check size={14} strokeWidth={3} aria-hidden="true" />
                </span>
                {p}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/* ───────── Privacy ───────── */

export function Privacy() {
  const { c, lang } = useSite();
  const icons = [HardDrive, ShieldCheck, Lock];
  return (
    <section id="privacy" className="relative py-24 sm:py-32" aria-labelledby="privacy-title" data-anim data-testid="privacy">
      <div className="safe-x mx-auto grid max-w-6xl items-center gap-14 lg:grid-cols-2">
        <div>
          <SectionHead id="privacy-title" kicker={c.privacy.kicker} title={c.privacy.title} sub={c.privacy.text} center={false} />
          <ul className="mt-10 flex flex-col gap-4">
            {c.privacy.points.map((p, k) => {
              const Icon = icons[k];
              return (
                <li key={p.title} className="flex gap-4" data-reveal style={{ '--stagger': k } as React.CSSProperties}>
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-emerald/30 bg-emerald/10 text-emerald">
                    <Icon size={20} aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="font-display font-semibold">{p.title}</h3>
                    <p className="mt-1 text-ink-2">{p.text}</p>
                  </div>
                </li>
              );
            })}
          </ul>
          <a href={pathFor('privacy', lang)} className="mt-8 inline-flex min-h-11 items-center gap-2 font-medium text-emerald hover:underline" data-testid="privacy-more">
            {c.privacy.more} {lang === 'ar' ? <ArrowLeft size={16} aria-hidden="true" /> : <ArrowRight size={16} aria-hidden="true" />}
          </a>
        </div>
        <div className="relative mx-auto aspect-square w-full max-w-[420px]" aria-hidden="true" data-reveal>
          <div className="privacy-orbit absolute inset-0 rounded-full border border-emerald/15" />
          <div className="privacy-orbit absolute inset-[12%] rounded-full border border-dashed border-emerald/25 [animation-direction:reverse]" />
          <div className="absolute inset-[24%] grid place-items-center rounded-[34%] border border-emerald/40 bg-[radial-gradient(circle,rgb(47_224_160/0.25),rgb(7_10_9/0.9)_70%)] shadow-[0_0_80px_-10px_rgb(47_224_160/0.5)]">
            <div className="w-[58%]">
              <HeartSticker />
            </div>
          </div>
          <span className="privacy-dot absolute left-1/2 top-0 h-3 w-3 -translate-x-1/2 rounded-full bg-emerald shadow-[0_0_14px_rgb(47_224_160)]" />
        </div>
      </div>
    </section>
  );
}

/* ───────── FAQ ───────── */

function QA({ q, a, open, onToggle }: { q: string; a: string; open: boolean; onToggle: () => void }) {
  const id = useId();
  return (
    <li className="border-b border-line">
      <h3>
        <button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle} className="flex min-h-16 w-full items-center gap-4 py-4 text-start font-display text-lg font-semibold" data-testid="faq-q">
          <span className="flex-1">{q}</span>
          <ChevronDown size={20} aria-hidden="true" className={cx('shrink-0 text-emerald transition-transform duration-300', open && 'rotate-180')} />
        </button>
      </h3>
      <div id={id} role="region" className={cx('grid transition-[grid-template-rows] duration-400 ease-out-soft', open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')} data-testid="faq-a">
        <div className="overflow-hidden" inert={!open || undefined}>
          <p className="pb-6 leading-[1.9] text-ink-2">{a}</p>
        </div>
      </div>
    </li>
  );
}

export function Faq() {
  const { c } = useSite();
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section id="faq" className="relative py-24 sm:py-32" aria-labelledby="faq-title" data-testid="faq">
      <div className="safe-x mx-auto grid max-w-6xl gap-12 lg:grid-cols-[0.8fr_1.2fr]">
        <SectionHead id="faq-title" kicker={c.faq.kicker} title={c.faq.title} center={false} className="lg:sticky lg:top-28 lg:self-start" />
        <ul className="border-t border-line" data-reveal>
          {c.faq.items.map((it, k) => (
            <QA key={it.q} q={it.q} a={it.a} open={open === k} onToggle={() => setOpen(open === k ? null : k)} />
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ───────── Final call to action ───────── */

export function Finale() {
  const { c, lang } = useSite();
  const Arrow = lang === 'ar' ? ArrowLeft : ArrowRight;
  return (
    <section className="relative pb-24 sm:pb-32" aria-labelledby="finale-title" data-anim data-testid="finale">
      <div className="safe-x mx-auto max-w-6xl">
        <div className="grain relative isolate overflow-hidden rounded-[40px] bg-[radial-gradient(120%_120%_at_50%_0%,#2fe0a0_0%,#0d9f6e_38%,#064a33_70%,#04140d_100%)] px-6 py-20 text-center sm:py-28" data-reveal>
          <span aria-hidden="true" className="float-sticker absolute start-[6%] top-[14%] w-20 sm:w-28" style={{ '--r': '-14deg' } as React.CSSProperties}>
            <LaughSticker />
          </span>
          <span aria-hidden="true" className="float-sticker absolute end-[7%] top-[18%] w-16 sm:w-24" style={{ '--r': '10deg', '--d': '-2s' } as React.CSSProperties}>
            <HeartSticker />
          </span>
          <span aria-hidden="true" className="float-sticker absolute bottom-[10%] end-[16%] hidden w-20 sm:block" style={{ '--r': '-6deg', '--d': '-4s' } as React.CSSProperties}>
            <CatSticker />
          </span>
          <h2 id="finale-title" className="display relative mx-auto max-w-3xl text-[clamp(2.2rem,6vw,4.4rem)] font-[800] text-[#04140d]">
            {c.finale.title}
          </h2>
          <p className="relative mx-auto mt-5 max-w-xl text-lg text-[#04140d]/80">{c.finale.text}</p>
          <a
            href={STUDIO}
            data-magnetic
            className="relative mt-10 inline-flex min-h-14 items-center gap-2 rounded-full bg-[#04140d] px-8 font-display text-base font-semibold text-emerald-bright shadow-[0_20px_50px_-15px_rgb(0_0_0/0.7)] transition-transform active:scale-[0.97]"
            data-testid="finale-cta"
          >
            {c.finale.cta} <Arrow size={18} aria-hidden="true" />
          </a>
        </div>
      </div>
    </section>
  );
}

export { PrimaryLink };
