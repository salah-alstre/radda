import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { COPY, type SiteCopy } from './copy';
import type { Lang, PageId } from './routes';

interface Site {
  lang: Lang;
  page: PageId;
  c: SiteCopy;
  dir: 'rtl' | 'ltr';
}
const Ctx = createContext<Site | null>(null);

export function SiteProvider({ lang, page, children }: { lang: Lang; page: PageId; children: ReactNode }) {
  return <Ctx.Provider value={{ lang, page, c: COPY[lang], dir: lang === 'ar' ? 'rtl' : 'ltr' }}>{children}</Ctx.Provider>;
}

export function useSite(): Site {
  const v = useContext(Ctx);
  if (!v) throw new Error('SiteProvider missing');
  return v;
}

// Theme shared with the studio (same storage key). Server render assumes dark, the default.
const listeners = new Set<() => void>();
const readTheme = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
export function useSiteTheme() {
  const theme = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    readTheme,
    () => 'dark' as const,
  );
  const toggle = () => {
    const next = readTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next === 'dark' ? '#070a09' : '#f4f7f5');
    try {
      localStorage.setItem('radda.theme', next);
    } catch {
      /* private mode: applies to this visit */
    }
    listeners.forEach((l) => l());
  };
  return { theme, toggle };
}

/** True when the visitor asked for less motion (checked on the client only). */
export const prefersReducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
