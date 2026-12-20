import { useEffect, useState } from 'react';
import { Languages, Menu, Moon, Sun, X } from 'lucide-react';
import { Logo } from '../components/Logo';
import { useSite, useSiteTheme } from './context';
import { PROJECTS, STUDIO, pathFor, type PageId } from './routes';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** The same page in the other language. */
function otherLangHref(page: PageId, lang: 'ar' | 'en') {
  const other = lang === 'ar' ? 'en' : 'ar';
  return page === 'notfound' ? pathFor('home', other) : pathFor(page, other);
}

export function PrimaryLink({ href, children, className, testid, onClick }: { href: string; children: React.ReactNode; className?: string; testid?: string; onClick?: () => void }) {
  return (
    <a
      href={href}
      onClick={onClick}
      data-testid={testid}
      data-magnetic
      className={cx(
        'group relative inline-flex min-h-12 items-center justify-center gap-2 overflow-hidden rounded-full bg-emerald px-6 font-display text-[15px] font-semibold text-on-emerald shadow-[0_10px_40px_-10px] shadow-emerald/60 transition-[transform,box-shadow] duration-300 ease-out-soft hover:shadow-[0_16px_50px_-12px] hover:shadow-emerald/80 active:scale-[0.97]',
        className,
      )}
    >
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/35 to-transparent transition-transform duration-700 ease-out-soft group-hover:translate-x-full" />
      <span className="relative inline-flex items-center gap-2">{children}</span>
    </a>
  );
}

export function GhostLink({ href, children, className, testid }: { href: string; children: React.ReactNode; className?: string; testid?: string }) {
  return (
    <a
      href={href}
      data-testid={testid}
      className={cx(
        'inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-line bg-panel/40 px-6 font-display text-[15px] font-semibold text-ink backdrop-blur transition-colors hover:border-emerald/50 hover:bg-emerald/10',
        className,
      )}
    >
      {children}
    </a>
  );
}

export function Nav() {
  const { c, lang, page } = useSite();
  const { theme, toggle } = useSiteTheme();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const home = pathFor('home', lang);
  const anchor = (id: string) => (page === 'home' ? `#${id}` : `${home}#${id}`);
  const links = [
    { href: home, label: c.nav.home, id: 'home' },
    { href: anchor('features'), label: c.nav.features, id: 'features' },
    { href: anchor('how'), label: c.nav.how, id: 'how' },
    { href: pathFor('templates', lang), label: c.nav.templates, id: 'templates' },
    { href: pathFor('community', lang), label: c.nav.community, id: 'community' },
    { href: anchor('faq'), label: c.nav.faq, id: 'faq' },
  ];

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 12);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', key);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', key);
      document.body.style.overflow = '';
    };
  }, [open]);

  const themeLabel = theme === 'dark' ? c.themeLight : c.themeDark;
  const iconBtn = 'grid h-11 w-11 place-items-center rounded-full text-ink-2 transition-colors hover:bg-ink/8 hover:text-ink';

  return (
    <header id="site-nav-bar" className="fixed inset-x-0 top-0 z-50 pt-[max(0.75rem,env(safe-area-inset-top))]" data-testid="site-nav">
      <div className="safe-x mx-auto max-w-6xl">
        <nav
          aria-label={c.nav.menu}
          className={cx(
            'flex items-center gap-1 rounded-full border py-1.5 ps-2 pe-1.5 transition-[background,border-color,box-shadow] duration-500',
            scrolled || open ? 'border-line bg-bg/75 shadow-[0_12px_40px_-20px_rgb(0_0_0/0.6)] backdrop-blur-xl' : 'border-transparent bg-transparent',
          )}
        >
          <a href={home} className="flex min-h-11 items-center gap-2 rounded-full pe-3" aria-label={c.brand} data-testid="nav-logo">
            <Logo size={36} />
            <span className="font-display text-lg font-bold">{c.brand}</span>
          </a>
          <ul className="mx-auto hidden items-center gap-0.5 lg:flex">
            {links.map((l) => (
              <li key={l.id}>
                <a
                  href={l.href}
                  aria-current={(l.id === 'home' && page === 'home') || (l.id === 'templates' && page === 'templates') || (l.id === 'community' && (page === 'community' || page === 'post')) ? 'page' : undefined}
                  className="rounded-full px-3.5 py-2 text-[15px] text-ink-2 transition-colors hover:text-ink aria-[current=page]:text-ink"
                  data-testid={`nav-${l.id}`}
                >
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
          <div className="ms-auto flex items-center gap-0.5 lg:ms-0">
            <a href={otherLangHref(page, lang)} hrefLang={lang === 'ar' ? 'en' : 'ar'} lang={lang === 'ar' ? 'en' : 'ar'} className={cx(iconBtn, 'hidden w-auto gap-1.5 px-3 text-sm sm:flex')} data-testid="lang-switch">
              <Languages size={18} aria-hidden="true" />
              <span>{c.langName}</span>
            </a>
            <button type="button" onClick={toggle} aria-label={themeLabel} title={themeLabel} className={iconBtn} data-testid="theme-switch">
              {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
            </button>
            <a href={STUDIO} className="ms-1 hidden min-h-11 items-center rounded-full bg-emerald px-5 font-display text-sm font-semibold text-on-emerald transition-transform active:scale-95 sm:inline-flex" data-testid="nav-start">
              {c.nav.start}
            </a>
            <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="site-menu" aria-label={open ? c.nav.close : c.nav.menu} className={cx(iconBtn, 'lg:hidden')} data-testid="nav-menu">
              {open ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>
        </nav>
        <div
          id="site-menu"
          hidden={!open}
          className="mt-2 rounded-3xl border border-line bg-bg/95 p-3 shadow-2xl backdrop-blur-xl lg:hidden"
          data-testid="mobile-menu"
        >
          <ul className="flex flex-col">
            {links.map((l) => (
              <li key={l.id}>
                <a href={l.href} onClick={() => setOpen(false)} className="flex min-h-12 items-center rounded-2xl px-4 font-display text-lg text-ink hover:bg-ink/5">
                  {l.label}
                </a>
              </li>
            ))}
            <li>
              <a href={otherLangHref(page, lang)} lang={lang === 'ar' ? 'en' : 'ar'} className="flex min-h-12 items-center gap-2 rounded-2xl px-4 text-ink-2 hover:bg-ink/5">
                <Languages size={18} aria-hidden="true" /> {c.langName}
              </a>
            </li>
          </ul>
          <a href={STUDIO} className="mt-2 flex min-h-13 items-center justify-center rounded-2xl bg-emerald font-display text-base font-semibold text-on-emerald">
            {c.nav.start}
          </a>
        </div>
      </div>
    </header>
  );
}

export function Footer() {
  const { c, lang, page } = useSite();
  const col = 'flex flex-col text-[15px]';
  // 44 px rows on touch screens, compact with a mouse.
  const link = 'flex min-h-11 min-w-11 w-fit items-center text-ink-2 transition-colors hover:text-emerald pointer-fine:min-h-9';
  return (
    <footer className="relative border-t border-line bg-bg-2/50" data-testid="site-footer">
      <div className="safe-x mx-auto grid max-w-6xl gap-10 py-14 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div className="flex flex-col gap-4">
          <a href={pathFor('home', lang)} className="flex items-center gap-2.5">
            <Logo size={40} />
            <span className="font-display text-xl font-bold">
              {c.brand} <span className="text-mute">· {lang === 'ar' ? c.brandLatin : 'ردّة'}</span>
            </span>
          </a>
          <p className="max-w-xs text-ink-2">{c.footer.tagline}</p>
          <a href={otherLangHref(page, lang)} lang={lang === 'ar' ? 'en' : 'ar'} className="inline-flex min-h-11 w-fit items-center gap-2 rounded-full border border-line px-4 text-sm text-ink-2 hover:border-emerald/50 hover:text-ink" data-testid="footer-lang">
            <Languages size={16} aria-hidden="true" /> {c.langName}
          </a>
        </div>
        <div className={col}>
          <h2 className="mb-1 font-display text-sm font-semibold text-mute">{c.footer.product}</h2>
          <a className={link} href={STUDIO}>{c.footer.studio}</a>
          <a className={link} href={pathFor('templates', lang)}>{c.nav.templates}</a>
          <a className={link} href={pathFor('community', lang)}>{c.nav.community}</a>
          <a className={link} href={PROJECTS}>{c.footer.projects}</a>
        </div>
        <div className={col}>
          <h2 className="mb-1 font-display text-sm font-semibold text-mute">{c.footer.help}</h2>
          <a className={link} href={pathFor('guide', lang)}>{c.guidePage.title}</a>
          <a className={link} href={`${pathFor('home', lang)}#faq`}>{c.nav.faq}</a>
          <a className={link} href={pathFor('about', lang)}>{c.aboutPage.title}</a>
        </div>
        <div className={col}>
          <h2 className="mb-1 font-display text-sm font-semibold text-mute">{c.footer.legal}</h2>
          <a className={link} href={pathFor('privacy', lang)}>{c.privacyPage.title}</a>
          <a className={link} href={pathFor('terms', lang)}>{c.termsPage.title}</a>
        </div>
      </div>
      <div className="safe-x mx-auto flex max-w-6xl flex-col gap-2 border-t border-line py-6 text-sm text-mute sm:flex-row sm:items-center sm:justify-between">
        <p data-testid="not-affiliated">{c.footer.independent}</p>
        <p className="shrink-0">© 2026 {c.brand}</p>
      </div>
    </footer>
  );
}
