import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Download, FolderInput, FolderOpen, Globe, Loader2, Pencil, Search, ShieldCheck, Star, Trash2, Upload } from 'lucide-react';
import { COMMUNITY_COPY } from '../lib/communityCopy';
import { downloadFile } from '../lib/share';
import { useEditor } from '../state/editor';
import { useI18n } from '../i18n';
import * as store from '../lib/storage';
import { toAppError } from '../lib/errors';
import { Button, Modal, cx } from './ui';

export function Thumb({ blob }: { blob: Blob | null }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) return;
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return <div className="checker h-16 w-16 shrink-0 overflow-hidden rounded-xl">{url && <img src={url} alt="" className="h-full w-full object-contain" />}</div>;
}

const fmtSize = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
type Filter = 'all' | 'fav' | 'image' | 'video' | 'frames' | `c:${string}`;
type Sort = 'recent' | 'name' | 'size';
type Tab = 'projects' | 'mine' | 'favorites';
// Community tabs load only when opened (they talk to the server; the projects tab never does).
const MyPosts = lazy(() => import('./CommunityLibrary').then((m) => ({ default: m.MyPosts })));
const Favorites = lazy(() => import('./CommunityLibrary').then((m) => ({ default: m.Favorites })));

export function Library({ open, onClose, onPublish }: { open: boolean; onClose: () => void; onPublish?: () => void }) {
  const ed = useEditor();
  const { t, err, lang } = useI18n();
  const [items, setItems] = useState<store.ProjectMeta[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [grouping, setGrouping] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('recent');
  const [busy, setBusy] = useState(false);
  const restoreRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<Tab>('projects');
  const kc = COMMUNITY_COPY[lang];

  const refresh = async () => {
    try {
      setItems(await store.listProjects());
      setUsage(await store.storageEstimate());
      setPersisted(await store.isPersisted());
    } catch (e) {
      setMsg(err(toAppError(e, 'storage-unavailable').code));
      setItems([]);
    }
  };

  useEffect(() => {
    if (open) {
      setMsg(null);
      setNote(null);
      void refresh();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await refresh();
    } catch (e) {
      setMsg(err(toAppError(e, 'storage-unavailable').code));
    }
  };

  const fmtDate = (n: number) => new Date(n).toLocaleString(lang === 'ar' ? 'ar' : 'en', { dateStyle: 'medium', timeStyle: 'short' });
  const collections = useMemo(() => [...new Set((items ?? []).map((p) => p.collection).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b, lang)), [items, lang]);
  const kinds = useMemo(() => new Set((items ?? []).map((p) => p.sourceKind)), [items]);
  const shown = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    const list = (items ?? []).filter((p) => {
      if (filter === 'fav' && !p.favorite) return false;
      if ((filter === 'image' || filter === 'video' || filter === 'frames') && p.sourceKind !== filter) return false;
      if (filter.startsWith('c:') && p.collection !== filter.slice(2)) return false;
      return !q || p.name.toLocaleLowerCase().includes(q) || (p.collection ?? '').toLocaleLowerCase().includes(q) || (p.sourceName ?? '').toLocaleLowerCase().includes(q);
    });
    if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name, lang));
    else if (sort === 'size') list.sort((a, b) => b.size - a.size);
    return list;
  }, [items, query, filter, sort, lang]);

  const filters: { id: Filter; label: string }[] = [
    { id: 'all', label: t.filterAll },
    { id: 'fav', label: `★ ${t.filterFavorites}` },
    ...(['image', 'video', 'frames'] as const).filter((k) => kinds.has(k)).map((k) => ({ id: k as Filter, label: t[`kind_${k}`] })),
    ...collections.map((c) => ({ id: `c:${c}` as Filter, label: `▦ ${c}` })),
  ];

  const backup = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const blob = await store.makeBackup();
      const d = new Date();
      const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      downloadFile(new File([blob], `radda-backup-${stamp}.raddabackup`, { type: 'application/octet-stream' }));
    } catch (e) {
      setMsg(err(toAppError(e, 'storage-unavailable').code));
    } finally {
      setBusy(false);
    }
  };
  const restore = async (f: File) => {
    setBusy(true);
    setMsg(null);
    setNote(null);
    try {
      const r = await store.restoreBackup(f);
      setNote(t.restoreDone.replace('{added}', String(r.added)).replace('{skipped}', String(r.skipped)));
      await refresh();
    } catch (e) {
      setMsg(err(toAppError(e, 'backup-invalid').code));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={t.libraryTitle} closeLabel={t.close} wide>
      <div role="tablist" aria-label={t.libraryTitle} className="mb-4 flex gap-1 rounded-full bg-paper-2 p-1">
        {(
          [
            ['projects', t.libraryTitle],
            ['mine', kc.myPosts],
            ['favorites', kc.favorites],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={cx('min-h-10 flex-1 rounded-full px-3 text-sm font-bold', tab === id ? 'bg-surface text-ink shadow' : 'text-ink-2')} data-testid={`library-tab-${id}`}>
            {label}
          </button>
        ))}
      </div>
      {tab !== 'projects' && <Suspense fallback={<Loader2 className="animate-spin" aria-label="…" />}>{tab === 'mine' ? <MyPosts /> : <Favorites />}</Suspense>}
      <div className={cx('flex flex-col gap-4', tab !== 'projects' && 'hidden')} data-testid="library">
        <p className="rounded-2xl bg-paper-2 p-3 text-sm">{t.libraryNote}</p>
        {msg && (
          <p role="alert" className="text-sm text-danger">
            {msg}
          </p>
        )}
        {note && (
          <p role="status" className="text-sm font-bold text-mint-2" data-testid="library-note">
            {note}
          </p>
        )}
        {items && items.length > 0 && (
          <div className="flex flex-col gap-2">
            <label className="relative">
              <Search size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-mute" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.librarySearch}
                aria-label={t.librarySearch}
                className="h-11 w-full rounded-xl border border-line bg-surface ps-9 pe-3 text-[16px]"
                data-testid="library-search"
              />
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              {filters.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={filter === f.id}
                  onClick={() => setFilter(f.id)}
                  className={cx('min-h-9 rounded-full px-3 text-sm font-bold', filter === f.id ? 'bg-mint text-on-mint' : 'bg-paper-2 text-ink-2 hover:bg-line/60')}
                  data-testid={`lib-filter-${f.id}`}
                >
                  {f.label}
                </button>
              ))}
              <label className="ms-auto flex items-center gap-1 text-xs text-mute">
                {t.sortBy}
                <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="h-9 rounded-lg border border-line bg-surface px-2 text-[16px] text-ink" data-testid="library-sort">
                  <option value="recent">{t.sortRecent}</option>
                  <option value="name">{t.sortName}</option>
                  <option value="size">{t.sortSize}</option>
                </select>
              </label>
            </div>
          </div>
        )}
        {items && items.length === 0 && <p className="text-mute">{t.libraryEmpty}</p>}
        {items && items.length > 0 && shown.length === 0 && <p className="text-mute">{t.noMatches}</p>}
        <datalist id="radda-collections">
          {collections.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <ul className="flex flex-col gap-2">
          {shown.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-2" data-testid="library-item" data-id={p.id}>
              <Thumb blob={p.thumb} />
              <div className="min-w-0 flex-1">
                {editing === p.id || grouping === p.id ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (editing === p.id) void act(() => store.renameProject(p.id, draft.trim() || t.untitled));
                      else void act(() => store.setCollection(p.id, draft));
                      setEditing(null);
                      setGrouping(null);
                    }}
                    className="flex gap-1"
                  >
                    <input
                      autoFocus
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      aria-label={editing === p.id ? t.projectName : t.collection}
                      placeholder={grouping === p.id ? t.collectionPlaceholder : undefined}
                      list={grouping === p.id ? 'radda-collections' : undefined}
                      maxLength={60}
                      className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-surface px-2 text-[16px]"
                      data-testid={grouping === p.id ? 'collection-input' : 'rename-input'}
                    />
                    <Button size="sm" type="submit" variant="primary" data-testid="library-confirm">
                      {t.confirm}
                    </Button>
                  </form>
                ) : (
                  <>
                    <div className="truncate font-bold" dir="auto">
                      {p.name}
                    </div>
                    <div className="flex flex-wrap gap-x-2 text-xs text-mute">
                      <span>{fmtDate(p.updatedAt)}</span>
                      <span>{t[`kind_${p.sourceKind}`]}</span>
                      <span className="ltr" data-testid="library-size">
                        {fmtSize(p.size)}
                      </span>
                      {p.collection && (
                        <span className="rounded bg-paper-2 px-1.5 text-ink-2" dir="auto" data-testid="library-collection-badge">
                          ▦ {p.collection}
                        </span>
                      )}
                    </div>
                  </>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap">
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`${p.favorite ? t.unfavorite : t.favorite}: ${p.name}`}
                  aria-pressed={!!p.favorite}
                  onClick={() => act(() => store.setFavorite(p.id, !p.favorite))}
                  data-testid="library-fav"
                >
                  <Star size={16} className={p.favorite ? 'fill-amber-400 text-amber-400' : ''} />
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  aria-label={`${t.open} ${p.name}`}
                  onClick={async () => {
                    onClose();
                    await ed.open(p.id, t.example);
                  }}
                  data-testid="library-open"
                >
                  <FolderOpen size={16} />
                </Button>
                {onPublish && (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`${kc.publishFromLibrary}: ${p.name}`}
                    title={kc.publishNeedsExport}
                    onClick={async () => {
                      onClose();
                      await ed.open(p.id, t.example);
                      onPublish();
                    }}
                    data-testid="library-publish"
                  >
                    <Globe size={16} />
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`${t.rename} ${p.name}`}
                  onClick={() => {
                    setGrouping(null);
                    setEditing(p.id);
                    setDraft(p.name);
                  }}
                  data-testid="library-rename"
                >
                  <Pencil size={16} />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`${t.setCollection}: ${p.name}`}
                  onClick={() => {
                    setEditing(null);
                    setGrouping(p.id);
                    setDraft(p.collection ?? '');
                  }}
                  data-testid="library-group"
                >
                  <FolderInput size={16} />
                </Button>
                <Button size="sm" variant="ghost" aria-label={`${t.duplicate} ${p.name}`} onClick={() => act(() => store.duplicateProject(p.id, t.copySuffix))} data-testid="library-duplicate">
                  <Copy size={16} />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`${t.delete} ${p.name}`}
                  onClick={() => {
                    if (confirm(t.deleteConfirm)) void act(() => store.deleteProject(p.id));
                  }}
                  data-testid="library-delete"
                >
                  <Trash2 size={16} />
                </Button>
              </div>
            </li>
          ))}
        </ul>

        <div className="flex flex-col gap-2 rounded-2xl bg-paper-2 p-3" data-testid="storage-box">
          {usage && usage.quota > 0 && (
            <>
              <div className="flex justify-between text-sm">
                <span className="font-bold">{t.storageUsed}</span>
                <span className="ltr tabular text-ink-2" data-testid="storage-usage">
                  {fmtSize(usage.usage)} / {fmtSize(usage.quota)}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-line" role="progressbar" aria-label={t.storageUsed} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((usage.usage / usage.quota) * 100)}>
                <div className="h-full rounded-full bg-mint" style={{ width: `${Math.max(1, Math.min(100, (usage.usage / usage.quota) * 100))}%` }} />
              </div>
            </>
          )}
          {persisted !== null && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-mute">
              <span data-testid="storage-persisted">{persisted ? t.storagePersisted : t.storageNotPersisted}</span>
              {!persisted && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    const ok = await store.requestPersistence();
                    setPersisted(ok);
                    if (!ok) setNote(t.persistDenied);
                  }}
                  data-testid="storage-persist"
                >
                  <ShieldCheck size={16} /> {t.requestPersist}
                </Button>
              )}
            </div>
          )}
          <div className="mt-1 font-bold">{t.backup}</div>
          <p className="text-xs text-mute">{t.backupHint}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={backup} disabled={busy || !items?.length} data-testid="library-backup">
              <Download size={16} /> {t.makeBackup}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => restoreRef.current?.click()} disabled={busy} data-testid="library-restore">
              <Upload size={16} /> {t.restoreBackup}
            </Button>
            {busy && <Loader2 size={18} className="animate-spin self-center" />}
            <input
              ref={restoreRef}
              type="file"
              hidden
              data-testid="library-restore-input"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void restore(f);
              }}
            />
          </div>
        </div>
      </div>
    </Modal>
  );
}

export function SettingsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ed = useEditor();
  const { t, lang, setLang } = useI18n();
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (open) setMsg(null);
  }, [open]);
  return (
    <Modal open={open} onClose={onClose} title={t.settings} closeLabel={t.close}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <div className="font-bold">{t.language}</div>
          <div className="flex gap-2">
            <Button variant={lang === 'ar' ? 'primary' : 'soft'} onClick={() => setLang('ar')} lang="ar">
              العربية
            </Button>
            <Button variant={lang === 'en' ? 'primary' : 'soft'} onClick={() => setLang('en')} lang="en" data-testid="lang-en">
              English
            </Button>
          </div>
        </div>
        <div className="rounded-2xl bg-paper-2 p-3">
          <div className="mb-2 font-bold">{t.lowMemory}</div>
          <p className="mb-2 text-sm text-mute">{t.lowMemoryDesc}</p>
          <Button variant={ed.settings.lowMemory ? 'primary' : 'soft'} size="sm" onClick={() => ed.setSettings({ lowMemory: !ed.settings.lowMemory })} aria-pressed={ed.settings.lowMemory}>
            {ed.settings.lowMemory ? '✓ ' : ''}
            {t.lowMemory}
          </Button>
        </div>
        <div>
          <div className="mb-1 font-bold">{t.privacy}</div>
          <p className="text-sm text-ink-2">{t.privacyBody}</p>
          <p className="mt-1 text-sm text-ink-2">{t.libraryNote}</p>
        </div>
        <Button
          variant="danger"
          data-testid="clear-data"
          onClick={async () => {
            if (!confirm(t.clearDataConfirm)) return;
            await store.clearAllData();
            setMsg(t.cleared);
          }}
        >
          <Trash2 size={18} /> {t.clearData}
        </Button>
        {msg && (
          <p role="status" className="text-sm font-bold text-mint-2">
            {msg}
          </p>
        )}
      </div>
    </Modal>
  );
}
