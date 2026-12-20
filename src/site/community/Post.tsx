// One sticker's page (/community/<publicId>/): large player, all actions, and a locally drawn QR
// code on wide screens. Unavailable posts (unpublished, hidden, removed) show a neutral notice.
import { useEffect, useState } from 'react';
import { ArrowRight, ArrowLeft, Flag, Repeat2, FlaskConical } from 'lucide-react';
import type { PublicPost } from '../../lib/communityTypes';
import { getPost, getStatus } from '../../lib/community';
import { CopyLinkButton, FavoriteButton, LikeButton, PermalinkQr, RemixLink, ReportForm, StickerPlayer, UseActions, copyFor, errText } from './parts';
import { pathFor, postIdOf, postPath, type Lang } from '../routes';
import { CommunityError } from '../../lib/community';

export default function Post({ lang }: { lang: Lang }) {
  const k = copyFor(lang);
  const id = postIdOf(location.pathname);
  const [post, setPost] = useState<PublicPost | null>(null);
  const [liked, setLiked] = useState(false);
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>(id ? 'loading' : 'missing');
  const [error, setError] = useState('');
  const [reporting, setReporting] = useState(false);
  const [note, setNote] = useState('');
  const [local, setLocal] = useState(false);
  const [wide, setWide] = useState(() => matchMedia('(min-width: 1024px)').matches);

  useEffect(() => {
    const mq = matchMedia('(min-width: 1024px)');
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  useEffect(() => {
    if (!id) return;
    let live = true;
    void getStatus().then((s) => live && setLocal(s.local));
    getPost(id)
      .then((r) => {
        if (!live) return;
        setPost(r.post);
        setLiked(r.liked);
        setState('ready');
        document.title = `${r.post.title} — ${k.communityTitle}`;
      })
      .catch((e) => {
        if (!live) return;
        if (e instanceof CommunityError && e.code === 'not-found') {
          setState('missing');
          // Not a page to index any more.
          const m = document.createElement('meta');
          m.name = 'robots';
          m.content = 'noindex';
          document.head.append(m);
        } else {
          setError(errText(k, e));
          setState('error');
        }
      });
    return () => {
      live = false;
    };
  }, [id, k]);

  const Back = lang === 'ar' ? ArrowRight : ArrowLeft;
  const back = (
    <a href={pathFor('community', lang)} className="inline-flex min-h-11 items-center gap-2 text-sm text-ink-2 hover:text-ink" data-testid="back-community">
      <Back size={16} aria-hidden="true" /> {k.backToCommunity}
    </a>
  );

  if (state === 'loading')
    return (
      <div className="grid gap-8 lg:grid-cols-[minmax(0,26rem)_1fr]" aria-busy="true">
        <div className="aspect-square animate-pulse rounded-3xl bg-ink/10 motion-reduce:animate-none" />
        <div className="flex flex-col gap-3">
          <div className="h-8 w-2/3 animate-pulse rounded bg-ink/10" />
          <div className="h-4 w-1/3 animate-pulse rounded bg-ink/10" />
        </div>
      </div>
    );
  if (state === 'missing' || state === 'error' || !post)
    return (
      <div className="flex flex-col items-start gap-4" role={state === 'error' ? 'alert' : 'status'} data-testid="post-missing">
        <p className="text-lg text-ink-2">{state === 'error' ? error : k.notFound}</p>
        {back}
      </div>
    );

  return (
    <div className="flex flex-col gap-6" data-testid="post-page" data-id={post.publicId}>
      {local && (
        <p className="flex items-start gap-2 rounded-2xl border border-sun/40 bg-sun/10 p-3 text-sm" role="note" data-testid="test-backend">
          <FlaskConical size={18} className="mt-0.5 shrink-0 text-sun" aria-hidden="true" /> {k.testBackend}
        </p>
      )}
      {back}
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,26rem)_1fr]">
        <div className="mx-auto w-full max-w-[26rem]">
          <StickerPlayer post={post} k={k} size="large" />
        </div>
        <div className="flex flex-col gap-4">
          <div>
            <h2 className="display text-3xl font-bold" data-testid="post-title">
              {post.title}
            </h2>
            <p className="mt-1 text-ink-2">
              <span data-testid="author">{k.anonymous}</span> · {k.categories[post.category]}
              {post.tags.length > 0 && <> · {post.tags.map((t) => `#${t}`).join(' ')}</>}
            </p>
            <p className="mt-1 text-sm text-mute tabular">
              {post.hasSound ? k.withSound : k.noSound} · {(post.durationMs / 1000).toFixed(1)}s · {post.uses} {lang === 'ar' ? 'استخدام' : 'uses'}
            </p>
            {post.parent && (
              <a href={postPath(post.parent.publicId, lang)} className="mt-2 inline-flex min-h-11 items-center gap-1 text-sm text-emerald underline-offset-4 hover:underline" data-testid="parent-link">
                <Repeat2 size={14} aria-hidden="true" /> {k.remixedFrom}
              </a>
            )}
          </div>
          <div className="flex items-center gap-1">
            <FavoriteButton id={post.publicId} k={k} />
            <LikeButton post={post} k={k} liked={liked} onError={setNote} />
            <CopyLinkButton id={post.publicId} k={k} lang={lang} />
          </div>
          {note && (
            <p className="text-sm text-ink-2" role="status">
              {note}
            </p>
          )}
          <RemixLink post={post} k={k} />
          <UseActions post={post} k={k} lang={lang} />
          <div className="grid items-start gap-4 lg:grid-cols-[1fr_auto]">
            <div>
              <button type="button" onClick={() => setReporting((v) => !v)} aria-expanded={reporting} className="flex min-h-11 items-center gap-2 rounded-full px-1 text-sm text-mute hover:text-ink" data-testid="report-open">
                <Flag size={15} aria-hidden="true" /> {k.report}
              </button>
              {reporting && <ReportForm post={post} k={k} />}
            </div>
            {wide && <PermalinkQr id={post.publicId} k={k} lang={lang} />}
          </div>
        </div>
      </div>
    </div>
  );
}
