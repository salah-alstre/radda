// /admin/community/: moderation. Every request is verified on the server (admin session cookie,
// scrypt password set with `npm run community:admin`); this page holds no secret and decides nothing.
import { AlphaPlayer } from '../../components/AlphaPlayer';
import { useCallback, useEffect, useState } from 'react';
import { LogOut, RefreshCw } from 'lucide-react';
import { cx } from '../Chrome';
import type { Lang } from '../routes';
import { postPath } from '../routes';

interface Report {
  id: string;
  public_id: string;
  reason: string;
  details: string;
  status: string;
  created_at: string;
  post_status: string | null;
  title: string | null;
  transparent?: boolean;
  with_sound?: boolean;
  total: number;
}
interface AdminPost {
  publicId: string;
  title: string;
  status: string;
  featured: boolean;
  publishedAt: string;
  likes: number;
  uses: number;
  media: { sticker: string; poster: string; alpha?: string | null; sound?: string | null };
  parent: { publicId: string } | null;
}
interface Audit {
  action: string;
  post_public_id: string | null;
  note: string;
  created_at: string;
  username: string | null;
}

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api/admin/${path}`, {
    method,
    headers: method === 'GET' ? {} : { 'X-Radda': '1', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
    cache: 'no-store',
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error((data as { error?: string }).error ?? 'error'), { status: r.status });
  return data as T;
}

const T = {
  ar: {
    login: 'دخول المشرفين',
    user: 'اسم المستخدم',
    pass: 'كلمة المرور',
    signIn: 'دخول',
    wrong: 'بيانات الدخول غير صحيحة، أو محاولات كثيرة.',
    unavailable: 'المجتمع غير متاح (لا توجد قاعدة بيانات).',
    reports: 'البلاغات',
    posts: 'المنشورات',
    settings: 'الإعدادات',
    audit: 'السجل',
    logout: 'خروج',
    noReports: 'لا بلاغات مفتوحة.',
    hide: 'إخفاء',
    restore: 'استعادة',
    approve: 'موافقة',
    remove: 'إزالة نهائية',
    feature: 'تمييز',
    unfeature: 'إلغاء التمييز',
    resolve: 'تمت المعالجة',
    dismiss: 'تجاهل',
    related: 'النسخ المرتبطة',
    note: 'ملاحظة (تُحفظ في السجل)',
    pause: 'إيقاف النشر مؤقتًا (الاستوديو يبقى شغّال)',
    review: 'مراجعة قبل النشر',
    removeConfirm: 'إزالة نهائية: تُحذف الملفات فورًا ولا يمكن التراجع. متابعة؟',
    all: 'الكل',
    search: 'بحث بالعنوان أو المعرّف',
    reportsOf: 'بلاغات على هذا المنشور: {n}',
  },
  en: {
    login: 'Moderator sign-in',
    user: 'Username',
    pass: 'Password',
    signIn: 'Sign in',
    wrong: 'Wrong credentials, or too many attempts.',
    unavailable: 'The community is not available (no database).',
    reports: 'Reports',
    posts: 'Posts',
    settings: 'Settings',
    audit: 'Audit log',
    logout: 'Sign out',
    noReports: 'No open reports.',
    hide: 'Hide',
    restore: 'Restore',
    approve: 'Approve',
    remove: 'Remove for good',
    feature: 'Feature',
    unfeature: 'Unfeature',
    resolve: 'Resolved',
    dismiss: 'Dismiss',
    related: 'Related copies',
    note: 'Note (kept in the audit log)',
    pause: 'Pause posting (the studio keeps working)',
    review: 'Review before publishing',
    removeConfirm: 'Remove for good: files are deleted now and this cannot be undone. Continue?',
    all: 'All',
    search: 'Search by title or id',
    reportsOf: 'Reports on this post: {n}',
  },
};

export default function Admin({ lang }: { lang: Lang }) {
  const t = T[lang];
  const [me, setMe] = useState<{ uploadsPaused: boolean; reviewRequired: boolean } | null | 'out' | 'unavailable'>(null);
  const refreshMe = useCallback(
    () =>
      api<{ settings: { uploadsPaused: boolean; reviewRequired: boolean } }>('GET', 'me')
        .then((r) => setMe(r.settings))
        .catch((e: { status?: number }) => setMe(e.status === 503 ? 'unavailable' : 'out')),
    [],
  );
  useEffect(() => void refreshMe(), [refreshMe]);
  if (me === null) return <div className="h-40 animate-pulse rounded-3xl bg-ink/10" />;
  if (me === 'unavailable') return <p role="status">{t.unavailable}</p>;
  if (me === 'out') return <Login t={t} onIn={refreshMe} />;
  return <Panel t={t} lang={lang} settings={me} onSettings={setMe} onOut={() => setMe('out')} />;
}

function Login({ t, onIn }: { t: (typeof T)['ar']; onIn: () => void }) {
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex max-w-sm flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setErr(false);
        try {
          await api('POST', 'login', { username: user, password: pass });
          setPass('');
          onIn();
        } catch {
          setErr(true);
        } finally {
          setBusy(false);
        }
      }}
      data-testid="admin-login"
    >
      <h2 className="font-display text-xl font-bold">{t.login}</h2>
      <label className="flex flex-col gap-1 text-sm">
        {t.user}
        <input value={user} onChange={(e) => setUser(e.target.value)} autoComplete="username" className="min-h-11 rounded-xl border border-line bg-bg px-3" data-testid="admin-user" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {t.pass}
        <input type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="current-password" className="min-h-11 rounded-xl border border-line bg-bg px-3" data-testid="admin-pass" />
      </label>
      {err && (
        <p role="alert" className="text-sm text-[#ff7a7a]">
          {t.wrong}
        </p>
      )}
      <button type="submit" disabled={busy || !user || !pass} className="min-h-11 rounded-full bg-emerald font-semibold text-on-emerald disabled:opacity-50" data-testid="admin-signin">
        {t.signIn}
      </button>
    </form>
  );
}

function Panel({ t, lang, settings, onSettings, onOut }: { t: (typeof T)['ar']; lang: Lang; settings: { uploadsPaused: boolean; reviewRequired: boolean }; onSettings: (s: { uploadsPaused: boolean; reviewRequired: boolean }) => void; onOut: () => void }) {
  const [tab, setTab] = useState<'reports' | 'posts' | 'settings' | 'audit'>('reports');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState('');
  const act = async (path: string, confirmText?: string) => {
    if (confirmText && !confirm(confirmText)) return false;
    try {
      await api('POST', path, { note });
      setNote('');
      setMsg('✓');
      return true;
    } catch (e) {
      setMsg((e as Error).message);
      return false;
    }
  };
  const tabBtn = (id: typeof tab, label: string) => (
    <button type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={cx('min-h-11 rounded-full px-4 text-sm font-medium', tab === id ? 'bg-emerald text-on-emerald' : 'text-ink-2 hover:text-ink')} data-testid={`admin-tab-${id}`}>
      {label}
    </button>
  );
  return (
    <div className="flex flex-col gap-4" data-testid="admin-panel">
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" className="flex flex-wrap gap-1 rounded-full border border-line p-1">
          {tabBtn('reports', t.reports)}
          {tabBtn('posts', t.posts)}
          {tabBtn('settings', t.settings)}
          {tabBtn('audit', t.audit)}
        </div>
        <button type="button" onClick={() => void api('POST', 'logout', {}).finally(onOut)} className="ms-auto flex min-h-11 items-center gap-2 rounded-full px-3 text-sm text-ink-2 hover:text-ink" data-testid="admin-logout">
          <LogOut size={16} aria-hidden="true" /> {t.logout}
        </button>
      </div>
      {tab !== 'settings' && tab !== 'audit' && (
        <label className="flex flex-col gap-1 text-sm">
          {t.note}
          <input value={note} onChange={(e) => setNote(e.target.value.slice(0, 500))} className="min-h-11 rounded-xl border border-line bg-bg px-3" data-testid="admin-note" />
        </label>
      )}
      <p role="status" className="min-h-5 text-sm text-mute">
        {msg}
      </p>
      {tab === 'reports' && <Reports t={t} lang={lang} act={act} />}
      {tab === 'posts' && <Posts t={t} lang={lang} act={act} />}
      {tab === 'settings' && (
        <div className="flex flex-col gap-3">
          {(
            [
              ['uploadsPaused', t.pause],
              ['reviewRequired', t.review],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex min-h-11 items-center gap-3">
              <input
                type="checkbox"
                checked={settings[key]}
                onChange={async (e) => {
                  try {
                    onSettings(await api('POST', 'settings', { [key]: e.target.checked }));
                  } catch (er) {
                    setMsg((er as Error).message);
                  }
                }}
                className="h-5 w-5"
                data-testid={`admin-${key}`}
              />
              {label}
            </label>
          ))}
        </div>
      )}
      {tab === 'audit' && <AuditLog />}
    </div>
  );
}

function Preview({ src, alpha, sound }: { src: string; alpha?: string | null; sound?: string | null }) {
  const [on, setOn] = useState(false);
  // A transparent post: the exact WebP over a checkerboard, playable with its sound.
  if (alpha)
    return (
      <div className="flex w-40 flex-col gap-1">
        <AlphaPlayer visual={alpha} sound={sound ?? null} playing={on} onEnded={() => setOn(false)} className="checker w-40 rounded-xl" testid="admin-alpha" />
        <button type="button" onClick={() => setOn((v) => !v)} className="min-h-9 rounded-full border border-line text-sm">
          {on ? '❚❚' : '▶'} WebP{sound ? ' + M4A' : ''}
        </button>
      </div>
    );
  return <video src={src} controls playsInline preload="none" className="aspect-square w-40 rounded-xl bg-black" />;
}

function Reports({ t, lang, act }: { t: (typeof T)['ar']; lang: Lang; act: (path: string, confirmText?: string) => Promise<boolean> }) {
  const [list, setList] = useState<Report[] | null>(null);
  const load = useCallback(() => void api<{ reports: Report[] }>('GET', 'reports').then((r) => setList(r.reports)), []);
  useEffect(load, [load]);
  if (!list) return null;
  if (!list.length) return <p data-testid="admin-no-reports">{t.noReports}</p>;
  return (
    <ul className="flex flex-col gap-3" data-testid="admin-reports">
      {list.map((r) => (
        <li key={r.id} className="flex flex-wrap gap-4 rounded-2xl border border-line p-3" data-testid="admin-report">
          <Preview src={`/api/community/media/${r.public_id}/sticker`} alpha={r.transparent ? `/api/community/media/${r.public_id}/alpha` : null} sound={r.transparent && r.with_sound ? `/api/community/media/${r.public_id}/sound` : null} />
          <div className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
            <a href={postPath(r.public_id, lang)} className="font-semibold underline-offset-4 hover:underline">
              {r.title ?? r.public_id}
            </a>
            <span className="text-mute">
              {r.reason} · {r.post_status ?? '—'} · {new Date(r.created_at).toLocaleString()} · {t.reportsOf.replace('{n}', String(r.total))}
            </span>
            {r.details && <p className="whitespace-pre-wrap rounded-xl bg-ink/5 p-2">{r.details}</p>}
            <div className="mt-1 flex flex-wrap gap-2">
              <ActionButton onClick={() => act(`posts/${r.public_id}/hide`).then(load)} testid="admin-hide">
                {t.hide}
              </ActionButton>
              <ActionButton onClick={() => act(`posts/${r.public_id}/restore`).then(load)}>{t.restore}</ActionButton>
              <ActionButton danger onClick={() => act(`posts/${r.public_id}/remove`, t.removeConfirm).then(load)} testid="admin-remove">
                {t.remove}
              </ActionButton>
              <ActionButton onClick={() => act(`reports/${r.id}/resolve`).then(load)} testid="admin-resolve">
                {t.resolve}
              </ActionButton>
              <ActionButton onClick={() => act(`reports/${r.id}/dismiss`).then(load)}>{t.dismiss}</ActionButton>
            </div>
            <Related id={r.public_id} t={t} lang={lang} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Related({ id, t, lang }: { id: string; t: (typeof T)['ar']; lang: Lang }) {
  const [list, setList] = useState<{ public_id: string; title: string; status: string }[] | null>(null);
  return (
    <details onToggle={(e) => (e.currentTarget as HTMLDetailsElement).open && !list && void api<{ related: typeof list }>('GET', `posts/${id}/related`).then((r) => setList(r.related ?? []))}>
      <summary className="min-h-11 cursor-pointer py-2 text-mute">{t.related}</summary>
      <ul className="flex flex-col gap-1">
        {(list ?? []).map((p) => (
          <li key={p.public_id}>
            <a href={postPath(p.public_id, lang)} className="underline-offset-4 hover:underline">
              {p.title}
            </a>{' '}
            <span className="text-mute">({p.status})</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Posts({ t, lang, act }: { t: (typeof T)['ar']; lang: Lang; act: (path: string, confirmText?: string) => Promise<boolean> }) {
  const [status, setStatus] = useState('all');
  const [q, setQ] = useState('');
  const [list, setList] = useState<AdminPost[] | null>(null);
  const load = useCallback(() => void api<{ posts: AdminPost[] }>('GET', `posts?status=${status}&q=${encodeURIComponent(q)}`).then((r) => setList(r.posts)), [status, q]);
  useEffect(load, [load]);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="min-h-11 rounded-xl border border-line bg-bg px-3" data-testid="admin-status">
          {['all', 'pending', 'published', 'hidden', 'unpublished', 'removed'].map((s) => (
            <option key={s} value={s}>
              {s === 'all' ? t.all : s}
            </option>
          ))}
        </select>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.search} className="min-h-11 flex-1 rounded-xl border border-line bg-bg px-3" />
        <button type="button" onClick={load} aria-label="refresh" className="grid h-11 w-11 place-items-center rounded-full border border-line">
          <RefreshCw size={16} aria-hidden="true" />
        </button>
      </div>
      <ul className="flex flex-col gap-3" data-testid="admin-posts">
        {(list ?? []).map((p) => (
          <li key={p.publicId} className="flex flex-wrap gap-4 rounded-2xl border border-line p-3" data-testid="admin-post" data-id={p.publicId} data-status={p.status}>
            {p.status !== 'removed' && <Preview src={p.media.sticker} alpha={p.media.alpha} sound={p.media.sound} />}
            <div className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
              <a href={postPath(p.publicId, lang)} className="font-semibold underline-offset-4 hover:underline">
                {p.title}
              </a>
              <span className="text-mute">
                {p.publicId} · {p.status}
                {p.featured ? ' · ★' : ''} · 👍 {p.likes} · ⬇ {p.uses}
              </span>
              <div className="mt-1 flex flex-wrap gap-2">
                {p.status === 'pending' && <ActionButton onClick={() => act(`posts/${p.publicId}/approve`).then(load)} testid="admin-approve">{t.approve}</ActionButton>}
                {p.status === 'published' && <ActionButton onClick={() => act(`posts/${p.publicId}/hide`).then(load)} testid="admin-hide">{t.hide}</ActionButton>}
                {p.status === 'hidden' && <ActionButton onClick={() => act(`posts/${p.publicId}/restore`).then(load)} testid="admin-restore">{t.restore}</ActionButton>}
                {p.status === 'published' && <ActionButton onClick={() => act(`posts/${p.publicId}/${p.featured ? 'unfeature' : 'feature'}`).then(load)} testid="admin-feature">{p.featured ? t.unfeature : t.feature}</ActionButton>}
                {p.status !== 'removed' && (
                  <ActionButton danger onClick={() => act(`posts/${p.publicId}/remove`, t.removeConfirm).then(load)} testid="admin-remove">
                    {t.remove}
                  </ActionButton>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AuditLog() {
  const [list, setList] = useState<Audit[] | null>(null);
  useEffect(() => void api<{ audit: Audit[] }>('GET', 'audit').then((r) => setList(r.audit)), []);
  return (
    <ol className="flex flex-col gap-1 text-sm" data-testid="admin-audit">
      {(list ?? []).map((a, i) => (
        <li key={i} className="rounded-xl bg-ink/5 px-3 py-2">
          <span className="tabular text-mute">{new Date(a.created_at).toLocaleString()}</span> · {a.username ?? '—'} · <b>{a.action}</b> {a.post_public_id ?? ''} {a.note && `— ${a.note}`}
        </li>
      ))}
    </ol>
  );
}

function ActionButton({ children, onClick, danger, testid }: { children: React.ReactNode; onClick: () => void; danger?: boolean; testid?: string }) {
  return (
    <button type="button" onClick={onClick} className={cx('min-h-11 rounded-full border px-4 text-sm', danger ? 'border-[#ff7a7a]/50 text-[#ff9b9b] hover:bg-[#ff7a7a]/10' : 'border-line hover:border-emerald/50')} data-testid={testid}>
      {children}
    </button>
  );
}
