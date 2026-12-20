// Community pages are pre-rendered as light shells; their interactive part (feed, post, moderation)
// is a separate chunk loaded after hydration, so other pages never download it.
import { useEffect, useRef, useState, type ComponentType } from 'react';
import { useSite } from '../context';
import { DocPage } from './Docs';
import { COPY } from '../copy';
import type { Lang } from '../routes';

type Loader = () => Promise<{ default: ComponentType<{ lang: Lang }> }>;

function Lazy({ load, fallback }: { load: Loader; fallback: React.ReactNode }) {
  const { lang } = useSite();
  const [C, setC] = useState<ComponentType<{ lang: Lang }> | null>(null);
  useEffect(() => {
    let live = true;
    void load().then((m) => live && setC(() => m.default));
    return () => {
      live = false;
    };
  }, [load]);
  return C ? <C lang={lang} /> : <>{fallback}</>;
}

const feed: Loader = () => import('../community/Feed');
const post: Loader = () => import('../community/Post');
const admin: Loader = () => import('../community/Admin');

function GridSkeleton() {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => (
        <li key={i} className="aspect-[4/5] animate-pulse rounded-3xl bg-ink/10 motion-reduce:animate-none" />
      ))}
    </ul>
  );
}

export function CommunityPage() {
  const { lang } = useSite();
  const k = COPY[lang].communityShell;
  return (
    <DocPage title={k.title} lead={k.lead} testid="page-community" wide>
      <Lazy load={feed} fallback={<GridSkeleton />} />
    </DocPage>
  );
}

export function PostPage() {
  const { lang } = useSite();
  return (
    <DocPage title={COPY[lang].communityShell.title} testid="page-post" wide>
      <Lazy load={post} fallback={<div className="aspect-square max-w-[26rem] animate-pulse rounded-3xl bg-ink/10" />} />
    </DocPage>
  );
}

export function AdminPage() {
  const { lang } = useSite();
  return (
    <DocPage title={COPY[lang].communityShell.admin} testid="page-admin" wide>
      <Lazy load={admin} fallback={<div className="h-40 animate-pulse rounded-3xl bg-ink/10" />} />
    </DocPage>
  );
}

/**
 * Home section "From Radda Community": loads only when the visitor scrolls near it, shows only posts
 * moderators featured, and stays hidden when there are none (or the community is unavailable).
 */
export function HomeCommunity() {
  const { lang } = useSite();
  const anchor = useRef<HTMLDivElement>(null);
  const [C, setC] = useState<ComponentType<{ lang: Lang }> | null>(null);
  useEffect(() => {
    if (!anchor.current) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        void import('../community/HomeSection').then((m) => setC(() => m.default));
      },
      { rootMargin: '800px 0px' },
    );
    io.observe(anchor.current);
    return () => io.disconnect();
  }, []);
  return <div ref={anchor}>{C && <C lang={lang} />}</div>;
}
