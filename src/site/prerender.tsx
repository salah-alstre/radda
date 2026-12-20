// Build-time only (run in Node by the radda-prerender Vite plugin): renders every public page and
// language from the built index.html template, each with its own head tags. No Node APIs here;
// the plugin writes the files.
import { renderToString } from 'react-dom/server';
import { SiteApp } from './SiteApp';
import { INDEXED, PAGES, pathFor, type Lang, type PageId } from './routes';
import { headTags, robots, sitemap } from './seo';

const LANGS: Lang[] = ['ar', 'en'];

function page(template: string, id: PageId, lang: Lang, origin: string) {
  const html = renderToString(<SiteApp page={id} lang={lang} />);
  return template
    .replace('<html lang="ar" dir="rtl"', `<html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"`)
    .replace('<!--head-->', headTags(id, lang, origin))
    .replace('<div id="root"><!--app--></div>', `<div id="root" data-page="${id}" data-lang="${lang}">${html}</div>`);
}

/** Every file to write: path relative to the output folder, and its HTML. */
export function renderSite(template: string, origin: string): { file: string; html: string }[] {
  if (!template.includes('<!--app-->')) throw new Error('index.html template already rendered');
  const out: { file: string; html: string }[] = [];
  for (const lang of LANGS) for (const p of PAGES) out.push({ file: `${pathFor(p.id, lang)}index.html`, html: page(template, p.id, lang, origin) });
  // Hosts serve /404.html for unknown paths; the client switches to English under /en/.
  out.push({ file: '/404.html', html: page(template, 'notfound', 'ar', origin) });
  out.push({ file: '/sitemap.xml', html: sitemap(origin, INDEXED) });
  out.push({ file: '/robots.txt', html: robots(origin) });
  return out;
}
