import { useEffect, useSyncExternalStore } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { applyUpdate, dismissUpdate, getPwa, getPwaServer, subscribePwa } from '../lib/pwa';
import { SiteProvider, useSite } from './context';
import { Footer, Nav } from './Chrome';
import { AboutPage, GuidePage, NotFoundPage, PrivacyPage, TermsPage } from './pages/Docs';
import { TemplatesPage } from './pages/TemplatesPage';
import { HomePage } from './pages/Home';
import { AdminPage, CommunityPage, PostPage } from './pages/CommunityPages';
import type { Lang, PageId } from './routes';
import { startMotion } from './motion';

function Page() {
  const { page, c } = useSite();
  switch (page) {
    case 'home':
      return <HomePage />;
    case 'templates':
      return <TemplatesPage />;
    case 'guide':
      return <GuidePage />;
    case 'privacy':
      return <PrivacyPage />;
    case 'terms':
      return <TermsPage />;
    case 'about':
      return <AboutPage />;
    case 'community':
      return <CommunityPage />;
    case 'post':
      return <PostPage />;
    case 'admin':
      return <AdminPage />;
    default:
      void c;
      return <NotFoundPage />;
  }
}

function Remember() {
  const { lang } = useSite();
  // The studio opens in the language of the last site page the visitor read.
  useEffect(() => {
    try {
      localStorage.setItem('radda.lang', lang);
    } catch {
      /* storage unavailable */
    }
  }, [lang]);
  return null;
}

function Motion() {
  const { page } = useSite();
  useEffect(() => startMotion(), [page]);
  return null;
}

export function SiteApp({ page, lang }: { page: PageId; lang: Lang }) {
  return (
    <SiteProvider page={page} lang={lang}>
      <SkipLink />
      <Remember />
      <Motion />
      <Nav />
      <main id="main" tabIndex={-1} className="outline-none">
        <Page />
      </main>
      <Footer />
      <UpdateToast />
    </SiteProvider>
  );
}

function UpdateToast() {
  const { lang } = useSite();
  const { updateReady } = useSyncExternalStore(subscribePwa, getPwa, getPwaServer);
  if (!updateReady) return null;
  return (
    <div role="status" className="fixed inset-x-3 bottom-[max(1rem,env(safe-area-inset-bottom))] z-[60] mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-line bg-panel px-4 py-3 shadow-2xl" data-testid="update-ready">
      <RefreshCw size={18} className="shrink-0 text-emerald" aria-hidden="true" />
      <span className="flex-1 text-[15px]">{lang === 'ar' ? 'نسخة جديدة من ردّة جاهزة.' : 'A new version of Radda is ready.'}</span>
      <button type="button" onClick={applyUpdate} className="min-h-11 rounded-full bg-emerald px-4 font-semibold text-on-emerald" data-testid="apply-update">
        {lang === 'ar' ? 'تحديث' : 'Update'}
      </button>
      <button type="button" onClick={dismissUpdate} className="grid h-11 w-11 place-items-center rounded-full text-ink-2 hover:text-ink" aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}>
        <X size={18} />
      </button>
    </div>
  );
}

function SkipLink() {
  const { c } = useSite();
  return (
    <a href="#main" className="fixed start-3 top-3 z-[60] -translate-y-24 rounded-full bg-emerald px-5 py-3 font-semibold text-on-emerald transition-transform focus:translate-y-0">
      {c.skip}
    </a>
  );
}
