// "من مجتمع ردّة" on the home page: real posts that moderators featured. Nothing is shown when
// there are none or the community is unavailable; a local test backend is labelled as such.
import { useEffect, useState } from 'react';
import type { PublicPost } from '../../lib/communityTypes';
import { getFeed, getStatus } from '../../lib/community';
import { DetailSheet, StickerCard, copyFor } from './parts';
import { SectionHead } from '../home/Section';
import { pathFor, type Lang } from '../routes';

export default function HomeSection({ lang }: { lang: Lang }) {
  const k = copyFor(lang);
  const [posts, setPosts] = useState<PublicPost[]>([]);
  const [open, setOpen] = useState<PublicPost | null>(null);
  const [local, setLocal] = useState(false);
  useEffect(() => {
    let live = true;
    void getStatus().then(async (s) => {
      if (!s.available || !live) return;
      setLocal(s.local);
      try {
        const page = await getFeed({ featured: true, limit: 8 });
        if (live) setPosts(page.posts);
      } catch {
        /* the section simply stays hidden */
      }
    });
    return () => {
      live = false;
    };
  }, []);
  if (!posts.length) return null;
  return (
    <section aria-labelledby="community-home-title" className="safe-x mx-auto max-w-6xl py-20" data-testid="home-community">
      <SectionHead id="community-home-title" kicker={k.communityTitle} title={k.homeTitle} sub={k.homeLead} />
      {local && (
        <p className="mx-auto mt-6 max-w-2xl rounded-2xl border border-sun/40 bg-sun/10 p-3 text-center text-sm" role="note" data-testid="test-backend">
          {k.testBackend}
        </p>
      )}
      <ul className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {posts.slice(0, 8).map((p) => (
          <StickerCard key={p.publicId} post={p} k={k} onOpen={setOpen} />
        ))}
      </ul>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <a href={pathFor('community', lang)} className="flex min-h-12 items-center rounded-full bg-emerald px-6 font-semibold text-on-emerald" data-testid="home-community-explore">
          {k.explore}
        </a>
        <a href={`${pathFor('community', lang)}?sort=trending`} className="flex min-h-12 items-center rounded-full border border-line px-6 hover:border-emerald/50">
          {k.tryAndRemix}
        </a>
      </div>
      {open && <DetailSheet post={open} k={k} lang={lang} onClose={() => setOpen(null)} />}
    </section>
  );
}
