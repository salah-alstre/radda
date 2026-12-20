import { CloudOff, Infinity as InfinityIcon, Mic, ShieldCheck } from 'lucide-react';
import { useSite } from '../context';
import { cx } from '../Chrome';
import { SectionHead } from './Section';
import { BubbleSticker, CatSticker, HeartSticker, LaughSticker } from '../art';
import { PlayableSticker } from './Hero';

function Card({ title, text, className, children, testid }: { title: string; text: string; className?: string; children: React.ReactNode; testid: string }) {
  return (
    <li
      className={cx(
        'feature-card group relative flex flex-col overflow-hidden rounded-[28px] border border-line bg-panel/70 p-6 transition-[border-color,transform] duration-500 ease-out-soft hover:-translate-y-0.5 hover:border-emerald/35',
        className,
      )}
      data-reveal
      data-testid={testid}
    >
      <div className="relative flex min-h-36 flex-1 items-center justify-center">{children}</div>
      <h3 className="display mt-5 text-xl font-semibold">{title}</h3>
      <p className="mt-2 leading-relaxed text-ink-2">{text}</p>
    </li>
  );
}

const waveHeights = Array.from({ length: 40 }, (_, i) => 0.2 + 0.8 * Math.abs(Math.sin(i * 0.55) * Math.cos(i * 0.21)));

function MiniWave({ bars = 28, className }: { bars?: number; className?: string }) {
  return (
    <span aria-hidden="true" className={cx('flex items-center gap-[3px]', className)}>
      {waveHeights.slice(0, bars).map((h, i) => (
        <span key={i} className="demo-wave w-[3px] rounded-full bg-emerald" style={{ height: `${h * 100}%`, animationDelay: `${i * -0.09}s` }} />
      ))}
    </span>
  );
}

export function Features() {
  const { c, lang } = useSite();
  const f = c.features.items;
  return (
    <section id="features" className="relative py-24 sm:py-32" aria-labelledby="features-title" data-anim data-testid="features">
      <div className="safe-x mx-auto max-w-6xl">
        <SectionHead id="features-title" kicker={c.features.kicker} title={c.features.title} />
        <ul className="mt-14 grid auto-rows-auto gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card title={f.sound.title} text={f.sound.text} className="sm:col-span-2 lg:row-span-2" testid="feature-sound">
            <div className="flex w-full flex-col items-center gap-6">
              <div className="relative w-44">
                <div aria-hidden="true" className="absolute inset-0 -z-10 scale-150 rounded-full bg-emerald/20 blur-3xl" />
                <PlayableSticker effect="pop" label={lang === 'ar' ? 'ملصق فقاعة ردّة' : 'Radda bubble sticker'}>
                  <BubbleSticker />
                </PlayableSticker>
              </div>
              <div className="flex h-16 w-full max-w-sm items-center gap-3 rounded-2xl border border-line bg-bg/60 px-4">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-emerald text-on-emerald" aria-hidden="true">♪</span>
                <MiniWave bars={34} className="h-9 flex-1 justify-between" />
                <span className="ltr text-xs tabular-nums text-mute">0:03</span>
              </div>
            </div>
          </Card>

          <Card title={f.video.title} text={f.video.text} className="sm:col-span-2" testid="feature-video">
            <div className="ltr flex w-full items-center gap-4" aria-hidden="true">
              <div className="relative flex flex-1 gap-1 overflow-hidden rounded-xl bg-bg/60 p-1.5">
                {[0, 1, 2, 3, 4, 5].map((k) => (
                  <span key={k} className="relative aspect-[3/4] flex-1 overflow-hidden rounded-md bg-gradient-to-b from-[#3c6e8f] to-[#1f3a2e]">
                    <span className="absolute inset-x-[18%] bottom-[18%] aspect-square rounded-full bg-sun" style={{ transform: `translateY(${-Math.abs(Math.sin(k * 0.9)) * 40}%)` }} />
                  </span>
                ))}
                <span className="demo-trim absolute inset-y-0 rounded-xl border-2 border-emerald shadow-[0_0_0_9999px_rgb(7_10_9/0.45)]" />
              </div>
              <span className="text-2xl text-emerald">→</span>
              <span className="w-20 shrink-0">
                <LaughSticker />
              </span>
            </div>
          </Card>

          <Card title={f.voice.title} text={f.voice.text} testid="feature-voice">
            <div className="flex flex-col items-center gap-4" aria-hidden="true">
              <span className="demo-mic relative grid h-20 w-20 place-items-center rounded-full bg-rose text-white">
                <Mic size={32} />
              </span>
              <MiniWave bars={18} className="h-6" />
            </div>
          </Card>

          <Card title={f.bg.title} text={f.bg.text} testid="feature-bg">
            <div className="relative aspect-square w-36 overflow-hidden rounded-2xl bg-[conic-gradient(#2a312e_25%,#1a201e_0_50%,#2a312e_0_75%,#1a201e_0)] [background-size:18px_18px]" aria-hidden="true">
              <span className="demo-wipe absolute inset-0 bg-gradient-to-b from-[#7fb6e6] via-[#cfe6f5] to-[#3f7d3a]" />
              <span className="absolute inset-[10%]">
                <CatSticker />
              </span>
              <span className="demo-wipe-line absolute inset-y-0 w-0.5 bg-white shadow-[0_0_12px_white]" />
            </div>
          </Card>

          <Card title={f.text.title} text={f.text.text} className="sm:col-span-2" testid="feature-text">
            <div className="flex w-full flex-col items-center gap-5" aria-hidden="true">
              <span className="demo-text display text-6xl font-[900] text-sun [paint-order:stroke] [-webkit-text-stroke:8px_#1a1f1d]">{lang === 'ar' ? 'هههههه' : 'HAHAHA'}</span>
              <span className="flex gap-2 text-xs">
                {(lang === 'ar' ? ['ارتداد', 'انزلاق', 'تكبير'] : ['Bounce', 'Slide', 'Zoom']).map((w, k) => (
                  <span key={w} className="demo-chip rounded-full border border-line px-3 py-1 text-ink-2" style={{ animationDelay: `${k * 2}s` }}>
                    {w}
                  </span>
                ))}
              </span>
            </div>
          </Card>

          <Card title={f.mix.title} text={f.mix.text} className="sm:col-span-2" testid="feature-mix">
            <div className="ltr relative flex w-full flex-col gap-2 rounded-2xl bg-bg/60 p-3" aria-hidden="true">
              {[
                { w: '70%', l: '4%', c: 'bg-emerald/80' },
                { w: '34%', l: '30%', c: 'bg-sky/80' },
                { w: '22%', l: '64%', c: 'bg-sun/80' },
              ].map((t, k) => (
                <div key={k} className="relative h-8 rounded-lg bg-white/5">
                  <span className={cx('absolute inset-y-1 flex items-center overflow-hidden rounded-md px-1.5', t.c)} style={{ width: t.w, insetInlineStart: t.l }}>
                    <MiniWave bars={22} className="h-4 opacity-70 [&>span]:bg-black/60" />
                  </span>
                </div>
              ))}
              <span className="demo-playhead absolute inset-y-1 w-0.5 rounded bg-white shadow-[0_0_10px_white]" />
            </div>
          </Card>

          <Card title={f.reactions.title} text={f.reactions.text} testid="feature-reactions">
            <div className="relative h-32 w-44" aria-hidden="true">
              <span className="absolute start-0 top-4 w-20 -rotate-12 transition-transform duration-500 group-hover:-translate-y-2">
                <HeartSticker />
              </span>
              <span className="absolute end-0 top-4 w-20 rotate-12 transition-transform duration-500 group-hover:-translate-y-2">
                <CatSticker />
              </span>
              <span className="absolute left-1/2 top-0 w-24 -translate-x-1/2 transition-transform duration-500 group-hover:-translate-y-3">
                <LaughSticker />
              </span>
            </div>
          </Card>

          <Card title={f.local.title} text={f.local.text} className="sm:col-span-2" testid="feature-local">
            <div className="flex items-center gap-6" aria-hidden="true">
              <span className="relative grid h-24 w-24 place-items-center rounded-3xl border border-emerald/40 bg-emerald/10 text-emerald">
                <span className="demo-orbit absolute inset-2 rounded-full border-2 border-dashed border-emerald/50" />
                <ShieldCheck size={36} />
              </span>
              <span className="h-px w-16 border-t-2 border-dashed border-line" />
              <span className="grid h-16 w-16 place-items-center rounded-2xl border border-line text-mute">
                <CloudOff size={28} />
              </span>
            </div>
          </Card>

          <Card title={f.free.title} text={f.free.text} testid="feature-free">
            <div className="flex flex-col items-center" aria-hidden="true">
              <InfinityIcon size={72} strokeWidth={1.6} className="demo-infinity text-emerald" />
            </div>
          </Card>
        </ul>
      </div>
    </section>
  );
}
