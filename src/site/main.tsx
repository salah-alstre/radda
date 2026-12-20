import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import './site.css';
import { SiteApp } from './SiteApp';
import { routeOf } from './routes';
import { COPY } from './copy';
import { startPwa } from '../lib/pwa';

startPwa();

const { id, lang } = routeOf(location.pathname);
const root = document.getElementById('root')!;
const app = (
  <StrictMode>
    <SiteApp page={id} lang={lang} />
  </StrictMode>
);
// Pages are pre-rendered at build time; an unknown path (served by a host's fallback) or the dev
// server renders from scratch instead.
const prerendered = root.dataset.page === id && root.dataset.lang === lang;
if (prerendered) hydrateRoot(root, app);
else {
  root.textContent = '';
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.title = COPY[lang].meta[id].title;
  createRoot(root).render(app);
}
