import { useEffect, useRef, useState } from 'react';
import { Pause, Play, SlidersHorizontal } from 'lucide-react';
import { prefersReducedMotion, useSite } from './context';
import { cx } from './Chrome';
import { studioWith } from './routes';
import type { TemplateCategory, TemplateId } from '../lib/templates';

// Static list so the gallery renders on the server without loading the template engine.
export const GALLERY: { id: TemplateId; category: TemplateCategory; ar: string; en: string; tint: string }[] = [
  { id: 'funny', category: 'funny', ar: 'مضحك', en: 'Funny', tint: '#ffd23f' },
  { id: 'laughing', category: 'funny', ar: 'ضحك', en: 'Laughing', tint: '#ffcc33' },
  { id: 'reaction', category: 'reactions', ar: 'ردود الدردشة', en: 'Chat reaction', tint: '#3ee0a6' },
  { id: 'angry', category: 'reactions', ar: 'غاضب', en: 'Angry', tint: '#ff5f5f' },
  { id: 'captions', category: 'reactions', ar: 'نص متحرك', en: 'Animated captions', tint: '#7c5cff' },
  { id: 'gaming', category: 'gaming', ar: 'ألعاب', en: 'Gaming', tint: '#5ec8ff' },
  { id: 'meme', category: 'memes', ar: 'ميمز عربي', en: 'Arabic meme', tint: '#f3f3f3' },
  { id: 'shock', category: 'memes', ar: 'والله؟!', en: 'Seriously?!', tint: '#ffe27a' },
  { id: 'cat', category: 'animals', ar: 'قطّوس', en: 'Kitty', tint: '#ff9f43' },
  { id: 'chick', category: 'animals', ar: 'صوصو', en: 'Chick', tint: '#ffd84d' },
  { id: 'birthday', category: 'celebration', ar: 'عيد ميلاد', en: 'Birthday', tint: '#ff8fb1' },
  { id: 'trophy', category: 'celebration', ar: 'مبروك', en: 'Congrats', tint: '#ffc21a' },
];
const CATS: TemplateCategory[] = ['funny', 'reactions', 'gaming', 'memes', 'animals', 'celebration'];

type Engine = typeof import('./stickerEngine');
let enginePromise: Promise<Engine> | null = null;
export const loadEngine = () => (enginePromise ??= import('./stickerEngine'));

export function StickerCard({ item, index }: { item: (typeof GALLERY)[number]; index: number }) {
  const { c, lang } = useSite();
  const ref = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const stopRef = useRef<(() => void) | null>(null);
  const name = lang === 'ar' ? item.ar : item.en;

  // Draw the resting frame once the card is near the viewport.
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    let live = true;
    const io = new IntersectionObserver(
      (es) => {
        if (!es.some((e) => e.isIntersecting)) return;
        io.disconnect();
        void loadEngine()
          .then((E) => E.loadSticker(item.id, lang).then((a) => ({ E, a })))
          .then(({ E, a }) => {
            const ctx = ref.current?.getContext('2d');
            if (!live || !ctx) return;
            E.drawSticker(ctx, a, undefined);
            setReady(true);
          });
      },
      { rootMargin: '300px' },
    );
    io.observe(el);
    return () => {
      live = false;
      io.disconnect();
      stopRef.current?.();
    };
  }, [item.id, lang]);

  const toggle = async () => {
    if (playing) {
      stopRef.current?.();
      return;
    }
    const E = await loadEngine();
    const a = await E.loadSticker(item.id, lang);
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    const still = prefersReducedMotion();
    let raf = 0;
    const end = () => {
      cancelAnimationFrame(raf);
      E.drawSticker(ctx, a, undefined);
      setPlaying(false);
      stopRef.current = null;
    };
    const h = E.playSound(a.sound(), end);
    stopRef.current = h.stop;
    setPlaying(true);
    if (still) return;
    const tick = () => {
      const t = (performance.now() - h.startedAt) / 1000;
      if (t >= E.STICKER_SECONDS) return;
      E.drawSticker(ctx, a, t);
      raf = requestAnimationFrame(tick);
    };
    tick();
  };

  return (
    <li
      className="group relative flex flex-col overflow-hidden rounded-[28px] border border-line bg-panel/60 transition-[transform,border-color] duration-500 ease-out-soft hover:-translate-y-1 hover:border-emerald/40"
      style={{ '--tint': item.tint, '--i': index } as React.CSSProperties}
      data-testid="sticker-card"
      data-id={item.id}
      data-state={playing ? 'playing' : 'idle'}
    >
      <div ref={wrap} className="relative aspect-square overflow-hidden">
        <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(70%_70%_at_50%_45%,color-mix(in_oklab,var(--tint)_26%,transparent),transparent_72%)] transition-opacity duration-500 group-data-[state=playing]:opacity-100 opacity-70" />
        <button
          type="button"
          onClick={toggle}
          className="absolute inset-0 grid place-items-center"
          aria-label={`${playing ? c.playground.pause : c.playground.play}: ${name}`}
          aria-pressed={playing}
          data-testid="sticker-play"
        >
          <canvas
            ref={ref}
            width={512}
            height={512}
            className={cx('h-[82%] w-[82%] drop-shadow-[0_18px_30px_rgb(0_0_0/0.35)] transition-[opacity,transform] duration-500 ease-out-soft', ready ? 'opacity-100' : 'opacity-0', playing ? 'scale-[1.04]' : 'group-hover:scale-[1.03]')}
          />
        </button>
        <span
          aria-hidden="true"
          className={cx(
            'pointer-events-none absolute bottom-2.5 end-2.5 grid h-9 w-9 place-items-center sm:h-10 sm:w-10 rounded-full border border-line bg-bg/70 text-ink backdrop-blur transition-colors',
            playing && 'border-emerald/60 bg-emerald text-on-emerald',
          )}
        >
          {playing ? <Pause size={16} /> : <Play size={16} className="translate-x-px" />}
        </span>
        {playing && (
          <span aria-hidden="true" className="pointer-events-none absolute bottom-3 start-3 flex h-6 items-end gap-[3px]">
            {[0, 1, 2, 3, 4].map((k) => (
              <span key={k} className="eq-bar w-[3px] rounded-full bg-emerald" style={{ animationDelay: `${k * 90}ms` }} />
            ))}
          </span>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-3">
        <span className="font-display font-semibold">{name}</span>
        <a href={studioWith({ template: item.id })} className="inline-flex min-h-10 items-center gap-1.5 rounded-full px-3 text-sm text-emerald transition-colors hover:bg-emerald/10" aria-label={c.playground.customizeLabel + name} data-testid="sticker-customize">
          <SlidersHorizontal size={15} aria-hidden="true" /> {c.playground.customize}
        </a>
      </div>
    </li>
  );
}

export function StickerGallery({ limit }: { limit?: number }) {
  const { c } = useSite();
  const [cat, setCat] = useState<TemplateCategory | 'all'>('all');
  const list = GALLERY.filter((g) => cat === 'all' || g.category === cat).slice(0, cat === 'all' ? limit : undefined);
  const chip = (id: TemplateCategory | 'all', label: string) => (
    <button
      key={id}
      type="button"
      onClick={() => setCat(id)}
      aria-pressed={cat === id}
      className={cx('min-h-11 shrink-0 rounded-full border px-4 text-[15px] transition-colors', cat === id ? 'border-emerald bg-emerald text-on-emerald' : 'border-line text-ink-2 hover:border-emerald/40 hover:text-ink')}
      data-testid={`cat-${id}`}
    >
      {label}
    </button>
  );
  return (
    <div className="flex flex-col gap-6" data-testid="sticker-gallery">
      <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0" role="group">
        {chip('all', c.playground.all)}
        {CATS.map((k) => chip(k, c.playground.categories[k]))}
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
        {list.map((g, i) => (
          <StickerCard key={g.id} item={g} index={i} />
        ))}
      </ul>
    </div>
  );
}
