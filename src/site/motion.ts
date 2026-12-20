// Site motion: scroll reveals, off-screen animation pausing, hero parallax and magnetic buttons.
// Everything here is progressive: the prerendered page is complete and readable without it, nothing
// hijacks scrolling, and every effect is transform/opacity only (no layout shift).

/** Devices that should get the calm version: reduced motion, or few cores / little memory. */
export function motionTier(): 'full' | 'lite' | 'none' {
  if (typeof window === 'undefined') return 'full';
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return 'none';
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if ((nav.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 4 || nav.connection?.saveData) return 'lite';
  return 'full';
}

export function startMotion(): () => void {
  const root = document.documentElement;
  const tier = motionTier();
  root.dataset.motion = tier;
  const cleanups: (() => void)[] = [];

  // Sections run their looping demos only while visible (saves battery; also on 'none' it is moot).
  const anim = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting) (e.target as HTMLElement).dataset.inView = '';
        else delete (e.target as HTMLElement).dataset.inView;
      }
    },
    { rootMargin: '120px 0px' },
  );
  document.querySelectorAll('[data-anim]').forEach((el) => anim.observe(el));
  cleanups.push(() => anim.disconnect());

  // Reveal: only elements still below the fold are hidden and then shown as they arrive, so
  // nothing that is already on screen flickers after hydration.
  if (tier !== 'none') {
    const reveal = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const el = e.target as HTMLElement;
          el.dataset.reveal = 'shown';
          reveal.unobserve(el);
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
    );
    const fold = innerHeight;
    document.querySelectorAll<HTMLElement>('[data-reveal]').forEach((el) => {
      if (el.getBoundingClientRect().top < fold) return;
      el.dataset.reveal = 'pending';
      reveal.observe(el);
    });
    cleanups.push(() => {
      reveal.disconnect();
      document.querySelectorAll<HTMLElement>('[data-reveal="pending"]').forEach((el) => (el.dataset.reveal = 'shown'));
    });
  }

  // Pointer effects only for a real mouse on a capable device.
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (tier === 'full' && finePointer) {
    // Hero parallax: layers drift a few pixels toward the pointer; one rAF per frame at most.
    const hero = document.querySelector<HTMLElement>('[data-testid=hero-visual]');
    const layers = hero ? [...hero.querySelectorAll<HTMLElement>('[data-depth]')] : [];
    if (hero && layers.length) {
      let raf = 0;
      let tx = 0;
      let ty = 0;
      const onMove = (ev: PointerEvent) => {
        tx = ev.clientX / innerWidth - 0.5;
        ty = ev.clientY / innerHeight - 0.5;
        if (!raf)
          raf = requestAnimationFrame(() => {
            raf = 0;
            for (const l of layers) {
              const d = Number(l.dataset.depth) || 0.5;
              l.style.transform = `translate3d(${(-tx * 18 * d).toFixed(1)}px, ${(-ty * 14 * d).toFixed(1)}px, 0)`;
            }
          });
      };
      addEventListener('pointermove', onMove, { passive: true });
      cleanups.push(() => {
        removeEventListener('pointermove', onMove);
        cancelAnimationFrame(raf);
        layers.forEach((l) => (l.style.transform = ''));
      });
    }

    // Magnetic buttons: the button leans a little toward the cursor and springs back.
    document.querySelectorAll<HTMLElement>('[data-magnetic]').forEach((el) => {
      const move = (ev: PointerEvent) => {
        const r = el.getBoundingClientRect();
        const x = (ev.clientX - (r.left + r.width / 2)) / r.width;
        const y = (ev.clientY - (r.top + r.height / 2)) / r.height;
        el.style.translate = `${(x * 10).toFixed(1)}px ${(y * 8).toFixed(1)}px`;
      };
      const leave = () => (el.style.translate = '');
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerleave', leave);
      cleanups.push(() => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerleave', leave);
        el.style.translate = '';
      });
    });
  }

  return () => cleanups.forEach((f) => f());
}
