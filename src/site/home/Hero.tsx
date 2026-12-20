import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Sparkles, Volume2 } from 'lucide-react';
import { prefersReducedMotion, useSite } from '../context';
import { cx, GhostLink, PrimaryLink } from '../Chrome';
import { STUDIO, studioWith } from '../routes';
import { BubbleSticker, CatSticker, HeartSticker, LaughSticker, WowSticker } from '../art';
import { playEffect } from '../audio';

/** A sticker you can tap: plays its built-in sound and bounces while it sounds. */
export function PlayableSticker({ effect, label, children, className, testid }: { effect: string; label: string; children: React.ReactNode; className?: string; testid?: string }) {
  const { c } = useSite();
  const [on, setOn] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const play = async () => {
    stop.current?.();
    setOn(true);
    const h = await playEffect(effect, () => setOn(false));
    stop.current = h?.stop ?? null;
    if (!h) setOn(false);
  };
  return (
    <button
      type="button"
      onClick={play}
      aria-label={`${c.hero.play}: ${label}`}
      data-playing={on || undefined}
      data-testid={testid}
      className={cx('sticker-btn group relative block cursor-pointer touch-manipulation select-none outline-none', className)}
    >
      <span aria-hidden="true" className="sticker-rings pointer-events-none absolute inset-[12%] rounded-full" />
      <span className="sticker-body block">{children}</span>
    </button>
  );
}

function Rotator({ words }: { words: string[] }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (prefersReducedMotion()) return;
    const t = setInterval(() => setI((x) => (x + 1) % words.length), 2600);
    return () => clearInterval(t);
  }, [words.length]);
  // Whole phrases swap (never letters), so Arabic shaping and direction stay intact.
  return (
    <span className="relative inline-grid h-[1.35em] overflow-hidden align-bottom" aria-hidden="true" data-testid="hero-rotator">
      {words.map((w, k) => (
        <span
          key={w}
          className={cx(
            'col-start-1 row-start-1 whitespace-nowrap bg-gradient-to-l from-emerald-bright to-emerald bg-clip-text text-transparent transition-[transform,opacity,filter] duration-700 ease-out-soft',
            k === i ? 'translate-y-0 opacity-100 blur-0' : k === (i + words.length - 1) % words.length ? '-translate-y-full opacity-0 blur-sm' : 'translate-y-full opacity-0 blur-sm',
          )}
        >
          {w}
        </span>
      ))}
    </span>
  );
}

/** A stylised phone with a group chat where the stickers play. Not a copy of any real app. */
function ChatPhone() {
  const { c, lang } = useSite();
  return (
    <div className="phone relative mx-auto w-[min(78vw,300px)] rounded-[44px] border border-white/10 bg-[#0d1311] p-2.5 shadow-[0_40px_120px_-30px_rgb(47_224_160/0.45),0_30px_60px_-30px_rgb(0_0_0/0.9)]" data-depth="0.3">
      <div className="relative flex aspect-[9/18.5] flex-col overflow-hidden rounded-[36px] bg-[#0f1714]">
        <div className="absolute left-1/2 top-2 z-10 h-5 w-20 -translate-x-1/2 rounded-full bg-black" />
        <div className="flex items-center gap-2.5 border-b border-white/5 bg-[#132019] px-4 pt-9 pb-3">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-gradient-to-br from-sun to-rose text-sm" aria-hidden="true">😎</span>
          <div className="leading-tight">
            <div className="text-[13px] font-semibold text-white">{c.hero.chatName}</div>
            <div className="text-[11px] text-emerald-bright">{c.hero.chatStatus}</div>
          </div>
        </div>
        <div className="chat-wall flex flex-1 flex-col gap-2.5 px-3 py-4 text-[13px]">
          {/* Start side = received (right in Arabic), end side = sent. */}
          <div className="max-w-[72%] self-start rounded-2xl rounded-ss-md bg-[#1d2a25] px-3 py-2 text-white/90">{c.hero.chatMsg1}</div>
          <div className="max-w-[78%] self-end rounded-2xl rounded-se-md bg-[#0f5a41] px-3 py-2 text-white">{c.hero.chatMsg2}</div>
          <PlayableSticker effect="boing" label={lang === 'ar' ? 'ملصق ضحك' : 'Laughing sticker'} className="w-[44%] self-start" testid="chat-sticker">
            <LaughSticker />
            <span className="absolute bottom-1 end-1 grid h-6 w-6 place-items-center rounded-full bg-black/55 text-white"><Volume2 size={13} /></span>
          </PlayableSticker>
          <PlayableSticker effect="meow" label={lang === 'ar' ? 'ملصق قطّ' : 'Cat sticker'} className="w-[42%] self-end">
            <CatSticker />
            <span className="absolute bottom-1 end-1 grid h-6 w-6 place-items-center rounded-full bg-black/55 text-white"><Volume2 size={13} /></span>
          </PlayableSticker>
        </div>
        <div className="flex items-center gap-2 border-t border-white/5 bg-[#132019] px-3 py-2.5">
          <div className="h-8 flex-1 rounded-full bg-white/8" />
          <span className="grid h-8 w-8 place-items-center rounded-full bg-emerald text-on-emerald"><Sparkles size={15} /></span>
        </div>
      </div>
    </div>
  );
}

/** Glowing sound wave across the hero floor. */
function Wave() {
  const bars = Array.from({ length: 72 }, (_, i) => {
    const x = i / 71;
    const h = 0.18 + 0.82 * Math.abs(Math.sin(x * 9.3) * Math.sin(x * 3.1 + 0.6)) * (1 - Math.abs(x - 0.5) * 1.1);
    return Math.max(0.08, h);
  });
  return (
    <div aria-hidden="true" className="hero-wave pointer-events-none absolute inset-x-0 bottom-0 flex h-40 items-end justify-center gap-[5px] opacity-70 [mask-image:linear-gradient(to_top,black,transparent)]">
      {bars.map((h, i) => (
        <span key={i} className="w-[5px] origin-bottom rounded-t-full bg-gradient-to-t from-emerald/0 via-emerald/50 to-emerald-bright" style={{ height: `${h * 100}%`, animationDelay: `${(i % 12) * -0.17}s` }} />
      ))}
    </div>
  );
}

export function Hero() {
  const { c, lang } = useSite();
  const Arrow = lang === 'ar' ? ArrowLeft : ArrowRight;
  return (
    <section className="hero grain relative isolate overflow-hidden pt-28 pb-24 sm:pt-36 lg:min-h-[min(100svh,960px)] lg:pb-32" aria-labelledby="hero-title" data-testid="hero">
      <div aria-hidden="true" className="absolute inset-0 -z-10">
        <div className="aurora aurora-a" />
        <div className="aurora aurora-b" />
        <div className="absolute inset-0 bg-[radial-gradient(circle,rgb(238_245_242/0.06)_1px,transparent_1.2px)] [background-size:24px_24px] [mask-image:radial-gradient(70%_60%_at_50%_40%,black,transparent)]" />
      </div>
      <Wave />
      <div className="safe-x relative mx-auto grid max-w-6xl items-center gap-14 lg:grid-cols-[1.08fr_0.92fr] lg:gap-8">
        <div className="relative z-10 text-center lg:text-start">
          <h1 id="hero-title" className="display text-[clamp(2.7rem,7.4vw,5.6rem)] font-[800]">
            <span className="block">{c.hero.title}</span>
            <span className="sr-only">{c.hero.rotating.join('، ')}</span>
            <span className="mt-2 block text-[0.56em] font-[700]">
              <Rotator words={c.hero.rotating} />
            </span>
          </h1>
          <p className="mx-auto mt-6 max-w-[34rem] text-lg leading-relaxed text-ink-2 sm:text-xl lg:mx-0">{c.hero.sub}</p>
          <div className="mt-9 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center lg:justify-start">
            <PrimaryLink href={STUDIO} testid="hero-cta" className="min-h-14 px-8 text-base">
              {c.hero.cta} <Arrow size={18} aria-hidden="true" />
            </PrimaryLink>
            <GhostLink href={studioWith({ example: '1' })} testid="hero-example" className="min-h-14 px-7 text-base">
              <Sparkles size={18} aria-hidden="true" /> {c.hero.example}
            </GhostLink>
          </div>
          <ul className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 text-[15px] text-ink-2 lg:justify-start">
            {c.hero.facts.map((f) => (
              <li key={f} className="flex items-center gap-2">
                <Check size={16} className="text-emerald" aria-hidden="true" /> {f}
              </li>
            ))}
          </ul>
        </div>

        <div className="relative mx-auto w-full max-w-[520px]" data-testid="hero-visual">
          <div aria-hidden="true" className="absolute left-1/2 top-1/2 -z-10 h-[78%] w-[78%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-emerald/25 blur-[90px]" />
          <ChatPhone />
          <div className="float-sticker absolute -start-1 top-[6%] w-[30%] sm:-start-4" style={{ '--r': '-10deg', '--d': '0s' } as React.CSSProperties} data-depth="0.9">
            <PlayableSticker effect="pop" label={lang === 'ar' ? 'ملصق فقاعة ردّة' : 'Radda bubble sticker'}>
              <BubbleSticker />
            </PlayableSticker>
          </div>
          <div className="float-sticker absolute -end-2 top-[2%] w-[27%] sm:-end-6" style={{ '--r': '12deg', '--d': '-1.6s' } as React.CSSProperties} data-depth="1.2">
            <PlayableSticker effect="bell" label={lang === 'ar' ? 'ملصق قلب' : 'Heart sticker'}>
              <HeartSticker />
            </PlayableSticker>
          </div>
          <div className="float-sticker absolute -end-3 bottom-[14%] w-[30%] sm:-end-8" style={{ '--r': '8deg', '--d': '-3.1s' } as React.CSSProperties} data-depth="0.7">
            <PlayableSticker effect="tada" label={lang === 'ar' ? 'ملصق واو' : 'Wow sticker'}>
              <WowSticker text={lang === 'ar' ? 'واو!' : 'WOW!'} />
            </PlayableSticker>
          </div>
          <p className="mt-6 flex items-center justify-center gap-2 text-sm text-mute">
            <Volume2 size={15} aria-hidden="true" /> {c.hero.tapHint}
          </p>
        </div>
      </div>
    </section>
  );
}
