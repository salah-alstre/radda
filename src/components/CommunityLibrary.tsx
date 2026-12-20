// Library tabs "My posts" and "Favorites". My posts come from the server for this browser's guest
// session (the server decides what is ours); favorites are a private list kept on this device.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { Check, Copy, ExternalLink, EyeOff, Eye, KeyRound, Loader2, Star, Trash2 } from 'lucide-react';
import { useI18n } from '../i18n';
import { COMMUNITY_COPY } from '../lib/communityCopy';
import type { MyPost, PublicPost } from '../lib/communityTypes';
import { PUBLIC_ID_RE } from '../lib/communityTypes';
import { CommunityError, deletePost, forgetMine, getFavorites, getFeed, myPosts, newRecoveryCode, permalink, recover, rememberMine, republish, subscribeLists, toggleFavorite, unpublish } from '../lib/community';
import { Button } from './ui';

type K = (typeof COMMUNITY_COPY)['ar'];
const errText = (k: K, e: unknown) => k.errors[e instanceof CommunityError ? e.code : 'unknown'];

function Row({ post, children, status }: { post: PublicPost; children?: React.ReactNode; status?: string }) {
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-2" data-testid="community-item" data-id={post.publicId}>
      {post.media.poster ? <img src={post.media.poster} alt="" width={56} height={56} loading="lazy" className="h-14 w-14 rounded-xl bg-paper-2 object-cover" /> : <span className="h-14 w-14 rounded-xl bg-paper-2" />}
      <div className="min-w-0 flex-1">
        <div className="truncate font-bold" dir="auto">
          {post.title}
        </div>
        {status && (
          <div className="text-xs text-mute" data-testid="community-item-status">
            {status}
          </div>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap gap-1">{children}</div>
    </li>
  );
}

export function MyPosts() {
  const { lang } = useI18n();
  const k = COMMUNITY_COPY[lang];
  const [list, setList] = useState<MyPost[] | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [code, setCode] = useState<{ id: string; code: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const r = await myPosts();
      setList(r.posts);
      r.posts.forEach((p) => rememberMine(p.publicId));
    } catch (e) {
      setList([]);
      setError(errText(k, e));
    }
  }, [k]);
  useEffect(() => void load(), [load]);

  const act = async (fn: () => Promise<unknown>, done?: string) => {
    setError('');
    setNote('');
    try {
      await fn();
      if (done) setNote(done);
      await load();
    } catch (e) {
      setError(errText(k, e));
    }
  };

  return (
    <div className="flex flex-col gap-3" data-testid="my-posts">
      <p className="rounded-2xl bg-paper-2 p-3 text-sm">{k.sessionNote}</p>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {note && (
        <p role="status" className="text-sm font-bold text-mint-2">
          {note}
        </p>
      )}
      {list === null && <Loader2 className="animate-spin" aria-label="…" />}
      {list?.length === 0 && !error && <p className="text-mute">{k.noMyPosts}</p>}
      <ul className="flex flex-col gap-2">
        {(list ?? []).map((p) => (
          <Row key={p.publicId} post={p} status={k.status[p.status]}>
            {p.status === 'published' && (
              <a href={permalink(p.publicId, lang)} target="_blank" rel="noopener" className="grid h-10 w-10 place-items-center rounded-xl hover:bg-paper-2" aria-label={`${k.open}: ${p.title}`}>
                <ExternalLink size={16} />
              </a>
            )}
            {(p.status === 'published' || p.status === 'pending') && (
              <Button size="sm" variant="ghost" onClick={() => act(() => unpublish(p.publicId), k.unpublishNote)} data-testid="my-unpublish">
                <EyeOff size={16} /> {k.unpublishAction}
              </Button>
            )}
            {p.status === 'unpublished' && (
              <Button size="sm" variant="ghost" onClick={() => act(() => republish(p.publicId))} data-testid="my-republish">
                <Eye size={16} /> {k.republishAction}
              </Button>
            )}
            {p.status !== 'removed' && (
              <Button
                size="sm"
                variant="ghost"
                aria-label={`${k.newCode}: ${p.title}`}
                onClick={() =>
                  act(async () => {
                    const r = await newRecoveryCode(p.publicId);
                    setCode({ id: p.publicId, code: r.recoveryCode });
                  })
                }
                data-testid="my-new-code"
              >
                <KeyRound size={16} />
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              aria-label={`${k.deleteAction}: ${p.title}`}
              onClick={() => {
                if (!confirm(k.deleteConfirm)) return;
                void act(async () => {
                  await deletePost(p.publicId);
                  forgetMine(p.publicId);
                });
              }}
              data-testid="my-delete"
            >
              <Trash2 size={16} />
            </Button>
          </Row>
        ))}
      </ul>
      {code && (
        <div className="flex flex-col gap-2 rounded-xl border-2 border-mint-2/40 p-3" data-testid="my-recovery">
          <p className="font-semibold">{k.recoveryTitle}</p>
          <p className="text-sm text-ink-2">{k.recoveryBody}</p>
          <div className="flex gap-2">
            <code className="ltr flex min-h-11 flex-1 select-all items-center justify-center rounded-xl bg-paper-2 px-3 font-mono text-sm tracking-wider">{code.code}</code>
            <Button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(code.code);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                } catch {
                  /* selectable */
                }
              }}
              aria-label={k.copyCode}
            >
              {copied ? <Check size={16} /> : <Copy size={16} />}
            </Button>
          </div>
        </div>
      )}
      <Recover k={k} onDone={() => void load()} />
      <p className="text-xs text-mute">{k.lostAccess}</p>
    </div>
  );
}

function Recover({ k, onDone }: { k: K; onDone: () => void }) {
  const [link, setLink] = useState('');
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const id = (link.trim().match(/([1-9A-HJ-NP-Za-km-z]{10,16})\/?(?:[?#].*)?$/) ?? [])[1] ?? '';
  return (
    <details className="rounded-2xl border border-line p-3">
      <summary className="min-h-9 cursor-pointer font-bold">{k.recoverTitle}</summary>
      <form
        className="mt-2 flex flex-col gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setMsg(null);
          try {
            const r = await recover(id, code);
            rememberMine(r.publicId);
            setCode('');
            setMsg({ ok: true, text: k.recovered });
            onDone();
          } catch (er) {
            setMsg({ ok: false, text: er instanceof CommunityError && er.code === 'rate' ? k.errors.rate : k.recoverFailed });
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="flex flex-col gap-1 text-sm">
          {k.recoverLink}
          <input value={link} onChange={(e) => setLink(e.target.value)} className="ltr h-11 rounded-xl border border-line bg-surface px-2 text-[16px]" data-testid="recover-link" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {k.recoverCode}
          <input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" spellCheck={false} className="ltr h-11 rounded-xl border border-line bg-surface px-2 font-mono text-[16px]" data-testid="recover-code" />
        </label>
        <Button type="submit" variant="primary" disabled={busy || !PUBLIC_ID_RE.test(id) || code.trim().length < 10} data-testid="recover-run">
          {k.recoverButton}
        </Button>
        {msg && (
          <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'text-sm font-bold text-mint-2' : 'text-sm text-danger'}>
            {msg.text}
          </p>
        )}
      </form>
    </details>
  );
}

export function Favorites() {
  const { lang } = useI18n();
  const k = COMMUNITY_COPY[lang];
  const ids = useSyncExternalStore(subscribeLists, () => getFavorites().join(','), () => '');
  const [posts, setPosts] = useState<PublicPost[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const list = ids ? ids.split(',') : [];
    if (!list.length) {
      setPosts([]);
      return;
    }
    let live = true;
    getFeed({ ids: list.slice(0, 100), limit: 48 })
      .then((r) => live && setPosts(r.posts))
      .catch((e) => live && (setPosts([]), setError(errText(k, e))));
    return () => {
      live = false;
    };
  }, [ids, k]);
  return (
    <div className="flex flex-col gap-3" data-testid="community-favorites">
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {posts === null && <Loader2 className="animate-spin" aria-label="…" />}
      {posts?.length === 0 && !error && <p className="text-mute">{k.emptyFavorites}</p>}
      <ul className="flex flex-col gap-2">
        {(posts ?? []).map((p) => (
          <Row key={p.publicId} post={p}>
            <a href={permalink(p.publicId, lang)} className="grid h-10 w-10 place-items-center rounded-xl hover:bg-paper-2" aria-label={`${k.open}: ${p.title}`}>
              <ExternalLink size={16} />
            </a>
            <Button size="sm" variant="ghost" aria-label={`${k.unfavorite}: ${p.title}`} onClick={() => toggleFavorite(p.publicId)} data-testid="fav-remove">
              <Star size={16} className="fill-amber-400 text-amber-400" />
            </Button>
          </Row>
        ))}
      </ul>
    </div>
  );
}
