// The community feed: search (Arabic/English, normalised on the server), sort, categories,
// device-only favorites, cursor pagination, and state restored when the visitor comes back.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Search, WifiOff, RefreshCw, FlaskConical } from 'lucide-react';
import { COMMUNITY_CATEGORIES, type CommunityCategory, type CommunityStatus, type PublicPost } from '../../lib/communityTypes';
import { getFavorites, getFeed, getStatus } from '../../lib/community';
import { CardSkeleton, DetailSheet, StickerCard, copyFor, errText, stopAll } from './parts';
import { STUDIO, type Lang } from '../routes';
import { cx } from '../Chrome';

type Sort = 'new' | 'trending' | 'used' | 'favorites';
interface Filters {
  sort: Sort;
  cat: CommunityCategory | null;
  q: string;
}
interface Snapshot extends Filters {
  posts: PublicPost[];
  next: string | null;
  y: number;
  at: number;
}
const SNAP = 'radda.communityFeed';

function readFilters(): Filters {
  const p = new URLSearchParams(location.search);
  const sort = (['new', 'trending', 'used', 'favorites'] as Sort[]).find((s) => s === p.get('sort')) ?? 'new';
  const cat = (COMMUNITY_CATEGORIES as readonly string[]).includes(p.get('cat') ?? '') ? (p.get('cat') as CommunityCategory) : null;
  return { sort, cat, q: (p.get('q') ?? '').slice(0, 60) };
}
const sameFilters = (a: Filters, b: Filters) => a.sort === b.sort && a.cat === b.cat && a.q === b.q;

export default function Feed({ lang }: { lang: Lang }) {
  const k = copyFor(lang);
  const [status, setStatus] = useState<CommunityStatus | null>(null);
  const [filters, setFilters] = useState<Filters>(readFilters);
  const [query, setQuery] = useState(filters.q);
  const [posts, setPosts] = useState<PublicPost[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'more' | 'error'>('loading');
  const [error, setError] = useState('');
  const [open, setOpen] = useState<PublicPost | null>(null);
  const [online, setOnline] = useState(() => navigator.onLine);
  const seq = useRef(0);
  const restored = useRef(false);
  const sentinel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    addEventListener('online', on);
    addEventListener('offline', on);
    void getStatus().then(setStatus);
    return () => {
      removeEventListener('online', on);
      removeEventListener('offline', on);
    };
  }, []);

  const load = useCallback(
    async (f: Filters, cursor: string | null) => {
      const id = ++seq.current;
      setState(cursor ? 'more' : 'loading');
      setError('');
      try {
        const page =
          f.sort === 'favorites'
            ? await getFeed({ ids: getFavorites().slice(0, 100), cat: f.cat, q: f.q, limit: 48 })
            : await getFeed({ sort: f.sort, cat: f.cat, q: f.q, cursor });
        if (id !== seq.current) return;
        setPosts((prev) => (cursor ? [...prev, ...page.posts.filter((p) => !prev.some((x) => x.publicId === p.publicId))] : page.posts));
        setNext(f.sort === 'favorites' ? null : page.next);
        setState('ready');
      } catch (e) {
        if (id !== seq.current) return;
        setError(errText(k, e));
        setState('error');
      }
    },
    [k],
  );

  // First load: restore the list and scroll position when coming back (same filters, < 10 min).
  useEffect(() => {
    if (status && !status.available) return;
    if (!restored.current) {
      restored.current = true;
      try {
        const snap = JSON.parse(sessionStorage.getItem(SNAP) ?? 'null') as Snapshot | null;
        if (snap && sameFilters(snap, filters) && Date.now() - snap.at < 10 * 60_000) {
          setPosts(snap.posts);
          setNext(snap.next);
          setState('ready');
          requestAnimationFrame(() => scrollTo(0, snap.y));
          return;
        }
      } catch {
        /* ignore */
      }
    }
    void load(filters, null);
  }, [filters, load, status]);

  // Keep the filters in the address (shareable, survives back/forward) and remember the list.
  useEffect(() => {
    const p = new URLSearchParams();
    if (filters.sort !== 'new') p.set('sort', filters.sort);
    if (filters.cat) p.set('cat', filters.cat);
    if (filters.q) p.set('q', filters.q);
    history.replaceState(history.state, '', location.pathname + (p.size ? `?${p}` : ''));
  }, [filters]);
  useEffect(() => {
    const save = () => {
      try {
        sessionStorage.setItem(SNAP, JSON.stringify({ ...filters, posts: posts.slice(0, 96), next, y: scrollY, at: Date.now() } satisfies Snapshot));
      } catch {
        /* storage full */
      }
    };
    addEventListener('pagehide', save);
    return () => removeEventListener('pagehide', save);
  }, [filters, posts, next]);

  // Debounced search.
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.q === query.trim() ? f : { ...f, q: query.trim() })), 350);
    return () => clearTimeout(t);
  }, [query]);

  // Next page when the end of the list comes near.
  useEffect(() => {
    if (!next || state !== 'ready' || !sentinel.current) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && void load(filters, next), { rootMargin: '600px' });
    io.observe(sentinel.current);
    return () => io.disconnect();
  }, [next, state, filters, load]);

  const set = (f: Partial<Filters>) => {
    stopAll();
    setFilters((prev) => ({ ...prev, ...f }));
  };

  if (status && !status.available)
    return (
      <p className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-4 text-ink-2" role="status" data-testid="community-unavailable">
        <WifiOff size={20} aria-hidden="true" /> {online ? k.unavailable : k.offline}
      </p>
    );

  const chip = (on: boolean) => cx('min-h-11 shrink-0 rounded-full border px-4 text-sm font-medium transition-colors', on ? 'border-emerald bg-emerald text-on-emerald' : 'border-line text-ink-2 hover:border-emerald/50 hover:text-ink');
  const empty = filters.sort === 'favorites' ? k.emptyFavorites : filters.q || filters.cat ? k.emptySearch : k.emptyFeed;

  return (
    <div className="flex flex-col gap-5" data-testid="community-feed">
      {status?.local && (
        <p className="flex items-start gap-2 rounded-2xl border border-sun/40 bg-sun/10 p-3 text-sm" role="note" data-testid="test-backend">
          <FlaskConical size={18} className="mt-0.5 shrink-0 text-sun" aria-hidden="true" /> {k.testBackend}
        </p>
      )}
      {!online && (
        <p className="flex items-center gap-2 rounded-2xl border border-line bg-surface p-3 text-sm" role="status">
          <WifiOff size={18} aria-hidden="true" /> {k.offline}
        </p>
      )}
      <div className="sticky top-[4.5rem] z-20 -mx-2 flex flex-col gap-3 rounded-3xl bg-bg/85 p-2 backdrop-blur">
        <label className="relative block">
          <span className="sr-only">{k.searchLabel}</span>
          <Search size={18} className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-mute" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value.slice(0, 60))}
            placeholder={k.searchPlaceholder}
            enterKeyHint="search"
            className="min-h-12 w-full rounded-full border border-line bg-surface ps-11 pe-4 text-[16px] outline-none focus:border-emerald"
            data-testid="community-search"
          />
        </label>
        <div role="group" aria-label={k.sortLabel} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {(['new', 'trending', 'used'] as const).map((s) => (
            <button key={s} type="button" aria-pressed={filters.sort === s} onClick={() => set({ sort: s })} className={chip(filters.sort === s)} data-testid={`sort-${s}`}>
              {k.sorts[s]}
            </button>
          ))}
          <button type="button" aria-pressed={filters.sort === 'favorites'} onClick={() => set({ sort: 'favorites' })} className={chip(filters.sort === 'favorites')} data-testid="sort-favorites">
            {k.favoritesFilter}
          </button>
        </div>
        <div role="group" aria-label={k.categoryLabel} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          <button type="button" aria-pressed={!filters.cat} onClick={() => set({ cat: null })} className={chip(!filters.cat)} data-testid="cat-all">
            {k.allCategories}
          </button>
          {COMMUNITY_CATEGORIES.map((c) => (
            <button key={c} type="button" aria-pressed={filters.cat === c} onClick={() => set({ cat: c })} className={chip(filters.cat === c)} data-testid={`cat-${c}`}>
              {k.categories[c]}
            </button>
          ))}
        </div>
      </div>

      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-busy={state === 'loading'} data-testid="community-grid">
        {state === 'loading' ? Array.from({ length: 8 }, (_, i) => <CardSkeleton key={i} />) : posts.map((p) => <StickerCard key={p.publicId} post={p} k={k} onOpen={setOpen} />)}
        {state === 'more' && Array.from({ length: 4 }, (_, i) => <CardSkeleton key={'m' + i} />)}
      </ul>

      {state === 'ready' && posts.length === 0 && (
        <div className="flex flex-col items-center gap-4 rounded-3xl border border-dashed border-line p-8 text-center" data-testid="community-empty">
          <p className="text-ink-2">{empty}</p>
          <a href={STUDIO} className="flex min-h-11 items-center rounded-full bg-emerald px-5 font-semibold text-on-emerald">
            {k.makeOne}
          </a>
        </div>
      )}
      {state === 'error' && (
        <div className="flex flex-col items-center gap-3 rounded-3xl border border-line p-6 text-center" role="alert" data-testid="community-error">
          <p className="text-ink-2">{online ? error : k.offline}</p>
          <button type="button" onClick={() => void load(filters, posts.length ? next : null)} className="flex min-h-11 items-center gap-2 rounded-full border border-line px-5 hover:border-emerald/50" data-testid="community-retry">
            <RefreshCw size={16} aria-hidden="true" /> {k.retry}
          </button>
        </div>
      )}
      {next && state === 'ready' && (
        <div ref={sentinel} className="flex justify-center">
          <button type="button" onClick={() => void load(filters, next)} className="min-h-11 rounded-full border border-line px-6 hover:border-emerald/50" data-testid="load-more">
            {k.loadMore}
          </button>
        </div>
      )}
      {open && <DetailSheet post={open} k={k} lang={lang} onClose={() => setOpen(null)} />}
    </div>
  );
}
