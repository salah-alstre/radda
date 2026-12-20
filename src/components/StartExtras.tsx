import { useEffect, useState } from 'react';
import { History, RotateCcw, X } from 'lucide-react';
import { useEditor } from '../state/editor';
import { useI18n } from '../i18n';
import * as store from '../lib/storage';
import { Thumb } from './Library';
import { Button } from './ui';

/** Start screen: recover unsaved work, and the most recent projects. */
export function StartExtras({ onLibrary }: { onLibrary: () => void }) {
  const ed = useEditor();
  const { t, lang } = useI18n();
  const [draft, setDraft] = useState<{ name: string; updatedAt: number } | null>(null);
  const [recent, setRecent] = useState<store.ProjectMeta[]>([]);

  useEffect(() => {
    let live = true;
    void store.getDraft().then((d) => live && setDraft(d && { name: d.name, updatedAt: d.updatedAt }));
    void store
      .listProjects()
      .then((l) => live && setRecent(l.slice(0, 4)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const when = (n: number) => new Date(n).toLocaleString(lang === 'ar' ? 'ar' : 'en', { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <div className="flex w-full max-w-md flex-col gap-4">
      {draft && (
        <div role="status" className="rise flex flex-col gap-2 rounded-2xl border border-mint-2 bg-mint-soft p-3 text-start" data-testid="draft-banner">
          <div className="flex items-center gap-2 font-bold">
            <RotateCcw size={18} /> {t.draftFound}
          </div>
          <p className="text-sm text-ink-2" dir="auto">
            {t.draftFoundBody.replace('{name}', draft.name).replace('{time}', when(draft.updatedAt))}
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="primary" onClick={() => void ed.recoverDraft(t.example)} data-testid="draft-restore">
              {t.draftRestore}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                void store.clearDraft().catch(() => undefined);
                setDraft(null);
              }}
              data-testid="draft-discard"
            >
              <X size={16} /> {t.draftDiscard}
            </Button>
          </div>
        </div>
      )}
      {recent.length > 0 && (
        <div className="rise flex flex-col gap-2" data-testid="recent-projects">
          <div className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-1.5 font-bold">
              <History size={16} /> {t.recentProjects}
            </span>
            <button type="button" className="text-mint-2 underline" onClick={onLibrary}>
              {t.showAll}
            </button>
          </div>
          <ul className="grid grid-cols-4 gap-2">
            {recent.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => void ed.open(p.id, t.example)} className="flex w-full flex-col items-center gap-1 rounded-xl p-1 hover:bg-paper-2" aria-label={`${t.open} ${p.name}`} data-testid="recent-open">
                  <Thumb blob={p.thumb} />
                  <span className="w-full truncate text-xs" dir="auto">
                    {p.name}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
