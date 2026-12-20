import { COPY } from './copy';
import { pathFor, type Lang, type PageId } from './routes';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** Head tags of one page. `origin` is the public site URL (SITE_URL at build time). */
export function headTags(id: PageId, lang: Lang, origin: string): string {
  const m = COPY[lang].meta[id];
  const tags = [`<title>${esc(m.title)}</title>`, `<meta name="description" content="${esc(m.description)}" />`];
  if (id === 'notfound' || id === 'admin') {
    tags.push(`<meta name="robots" content="${id === 'admin' ? 'noindex, nofollow' : 'noindex'}" />`);
    return tags.join('\n    ');
  }
  if (id === 'post') {
    // One template serves every permalink: no canonical here (the page is per sticker). The share
    // preview names no one: every post is by “Anonymous”.
    tags.push(
      `<meta property="og:type" content="website" />`,
      `<meta property="og:site_name" content="${lang === 'ar' ? 'ردّة' : 'Radda'}" />`,
      `<meta property="og:title" content="${esc(m.title)}" />`,
      `<meta property="og:description" content="${esc(m.description)}" />`,
      `<meta property="og:image" content="${origin}/og-${lang}.png" />`,
      `<meta property="og:image:width" content="1200" />`,
      `<meta property="og:image:height" content="630" />`,
      `<meta name="twitter:card" content="summary_large_image" />`,
      `<meta name="twitter:title" content="${esc(m.title)}" />`,
      `<meta name="twitter:image" content="${origin}/og-${lang}.png" />`,
    );
    return tags.join('\n    ');
  }
  const url = (l: Lang) => origin + pathFor(id, l);
  tags.push(
    `<link rel="canonical" href="${url(lang)}" />`,
    `<link rel="alternate" hreflang="ar" href="${url('ar')}" />`,
    `<link rel="alternate" hreflang="en" href="${url('en')}" />`,
    `<link rel="alternate" hreflang="x-default" href="${url('ar')}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${lang === 'ar' ? 'ردّة' : 'Radda'}" />`,
    `<meta property="og:title" content="${esc(m.title)}" />`,
    `<meta property="og:description" content="${esc(m.description)}" />`,
    `<meta property="og:url" content="${url(lang)}" />`,
    `<meta property="og:locale" content="${lang === 'ar' ? 'ar_AR' : 'en_US'}" />`,
    `<meta property="og:locale:alternate" content="${lang === 'ar' ? 'en_US' : 'ar_AR'}" />`,
    `<meta property="og:image" content="${origin}/og-${lang}.png" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${esc(COPY[lang].meta.home.title)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(m.title)}" />`,
    `<meta name="twitter:description" content="${esc(m.description)}" />`,
    `<meta name="twitter:image" content="${origin}/og-${lang}.png" />`,
  );
  for (const data of structuredData(id, lang, origin)) tags.push(`<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`);
  return tags.join('\n    ');
}

/**
 * schema.org data that only restates what the page shows: what Radda is and that it is free.
 * No ratings, reviews or counts (there are none to report).
 */
function structuredData(id: PageId, lang: Lang, origin: string): object[] {
  const c = COPY[lang];
  const home = origin + pathFor('home', lang);
  const out: object[] = [];
  if (id === 'home') {
    out.push(
      {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: lang === 'ar' ? 'ردّة' : 'Radda',
        alternateName: lang === 'ar' ? 'Radda' : 'ردّة',
        url: home,
        inLanguage: lang,
      },
      {
        '@context': 'https://schema.org',
        '@type': 'WebApplication',
        name: lang === 'ar' ? 'ردّة' : 'Radda',
        url: origin + '/studio/',
        description: c.meta.home.description,
        applicationCategory: 'MultimediaApplication',
        operatingSystem: 'Any (web browser)',
        browserRequirements: 'Requires a modern browser with JavaScript',
        inLanguage: ['ar', 'en'],
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        image: `${origin}/og-${lang}.png`,
      },
      {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        inLanguage: lang,
        mainEntity: c.faq.items.map((q) => ({ '@type': 'Question', name: q.q, acceptedAnswer: { '@type': 'Answer', text: q.a } })),
      },
    );
  } else if (id !== 'notfound') {
    out.push({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: c.nav.home, item: home },
        { '@type': 'ListItem', position: 2, name: c.meta[id].title.split(' — ')[0], item: origin + pathFor(id, lang) },
      ],
    });
  }
  return out;
}

/** sitemap.xml: every public page in both languages, with hreflang alternates. */
export function sitemap(origin: string, ids: Exclude<PageId, 'notfound' | 'post' | 'admin'>[]): string {
  const urls = ids.flatMap((id) =>
    (['ar', 'en'] as Lang[]).map(
      (lang) => `  <url>
    <loc>${origin}${pathFor(id, lang)}</loc>
    <xhtml:link rel="alternate" hreflang="ar" href="${origin}${pathFor(id, 'ar')}"/>
    <xhtml:link rel="alternate" hreflang="en" href="${origin}${pathFor(id, 'en')}"/>
    <xhtml:link rel="alternate" hreflang="x-default" href="${origin}${pathFor(id, 'ar')}"/>
  </url>`,
    ),
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.join('\n')}
</urlset>
`;
}

export function robots(origin: string): string {
  // The studio and the library are tools, not pages to index (they are also noindex).
  return `User-agent: *
Allow: /
Disallow: /studio/
Disallow: /projects/
Disallow: /admin/
Disallow: /api/

Sitemap: ${origin}/sitemap.xml
`;
}
