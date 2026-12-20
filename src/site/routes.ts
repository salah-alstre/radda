export type Lang = 'ar' | 'en';
export type PageId = 'home' | 'templates' | 'guide' | 'privacy' | 'terms' | 'about' | 'community' | 'post' | 'admin' | 'notfound';

/** Public pages. Arabic lives at the root, English under /en/. The studio is a separate app. */
export const PAGES: { id: Exclude<PageId, 'notfound'>; path: string }[] = [
  { id: 'home', path: '/' },
  { id: 'templates', path: '/templates/' },
  { id: 'guide', path: '/guide/' },
  { id: 'privacy', path: '/privacy/' },
  { id: 'terms', path: '/terms/' },
  { id: 'about', path: '/about/' },
  { id: 'community', path: '/community/' },
  // Template for every permalink /community/<publicId>/ (rewritten by the host).
  { id: 'post', path: '/community/post/' },
  { id: 'admin', path: '/admin/community/' },
];

/** Pages listed in the sitemap (the post template and moderation are not pages to index). */
export const INDEXED = PAGES.map((p) => p.id).filter((id): id is Exclude<PageId, 'notfound' | 'post' | 'admin'> => id !== 'post' && id !== 'admin');
const PERMALINK = /^\/community\/([1-9A-HJ-NP-Za-km-z]{10,16})\/$/;

/** The public id of a permalink path, if it is one. */
export function postIdOf(pathname: string): string | null {
  let p = pathname.replace(/index\.html$/, '');
  if (!p.endsWith('/')) p += '/';
  if (p.startsWith('/en/')) p = p.slice(3);
  return PERMALINK.exec(p)?.[1] ?? null;
}
export const postPath = (id: string, lang: Lang) => `${lang === 'en' ? '/en' : ''}/community/${id}/`;

export const STUDIO = '/studio/';
export const PROJECTS = '/projects/';
export const studioWith = (q: Record<string, string>) => `${STUDIO}?${new URLSearchParams(q)}`;

export function pathFor(id: Exclude<PageId, 'notfound'>, lang: Lang) {
  const p = PAGES.find((x) => x.id === id)!.path;
  return lang === 'en' ? `/en${p}` : p;
}

/** Which page and language a URL path shows (unknown paths are the 404 page). */
export function routeOf(pathname: string): { id: PageId; lang: Lang } {
  let p = pathname.replace(/index\.html$/, '');
  if (!p.endsWith('/')) p += '/';
  let lang: Lang = 'ar';
  if (p === '/en/' || p.startsWith('/en/')) {
    lang = 'en';
    p = p.slice(3) || '/';
  }
  const hit = PAGES.find((x) => x.path === p);
  if (!hit && PERMALINK.test(p)) return { id: 'post', lang };
  return { id: hit ? hit.id : 'notfound', lang };
}
