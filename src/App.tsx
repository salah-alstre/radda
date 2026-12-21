import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { applyUpdate, dismissUpdate, getPwa, getPwaServer, isIOS, promptInstall, subscribePwa } from './lib/pwa';
import {
  LayoutTemplate,
  ChevronDown,
  ChevronUp,
  FolderOpen,
  Grid2x2,
  ImagePlus,
  Layers,
  Loader2,
  MessageCircle,
  Moon,
  MoreVertical,
  Plus,
  Redo2,
  Save,
  Settings,
  Sparkles,
  Sun,
  Timer,
  Type,
  Undo2,
  Volume2,
  X,
  Image as ImageIcon,
  Shapes,
  Sparkle,
  SwatchBook,
  MonitorDown,
  RefreshCw,
} from 'lucide-react';
import { useEditor } from './state/editor';
import { useI18n } from './i18n';
import { Logo } from './components/Logo';
import { Stage, type Backdrop, type Tool } from './components/Stage';
import { CanvasToolbar, CanvasViewport, useFullscreen } from './components/Workspace';
import { useTheme } from './lib/theme';
import { Timeline, TrimFields, Transport } from './components/Timeline';
import { ImagePanel } from './components/ImagePanel';
import { BackgroundPanel } from './components/BackgroundPanel';
import { EffectsPanel } from './components/EffectsPanel';
import { ElementsPanel } from './components/ElementsPanel';
import { CropEditor } from './components/CropEditor';
import { AutoRemove } from './components/AutoRemove';
import { AudioPanel } from './components/AudioPanel';
import { LayersPanel, makeCaption, requestCaptionEdit, TextPanel } from './components/TextPanel';
import { ExportSheet } from './components/ExportSheet';
import { PublishStatus } from './components/PublishReceipt';
import { HelpModals } from './components/Guides';
import { Library, SettingsSheet } from './components/Library';
import { TemplatesSheet, startTemplate } from './components/Templates';
import { TEMPLATES } from './lib/templates';
import { getDraft } from './lib/storage';
import { StartExtras } from './components/StartExtras';
import { ChatPreview } from './components/ChatPreview';
import { Button, IconButton, cx } from './components/ui';
import { transcodeToH264 } from './lib/export';
import { toAppError } from './lib/errors';
import { openRemix, remixIdFrom } from './lib/remix';
import { COMMUNITY_COPY } from './lib/communityCopy';

type Tab = 'image' | 'background' | 'effects' | 'text' | 'elements' | 'audio' | 'layers';
const BACKDROP_KEY = 'radda.backdrop';
const BACKDROPS: Backdrop[] = ['checker', 'dark', 'light'];
const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/heic,image/heif,video/mp4,video/quicktime,video/webm,.png,.jpg,.jpeg,.webp,.gif,.heic,.heif,.mp4,.mov,.m4v,.webm';

function useIsDesktop() {
  const q = '(min-width: 1024px)';
  const [d, setD] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const h = () => setD(m.matches);
    m.addEventListener('change', h);
    return () => m.removeEventListener('change', h);
  }, []);
  return d;
}

function FilePickButton({
  onFile,
  children,
  className,
  variant = 'primary',
  size = 'lg',
  testid,
}: {
  onFile: (f: File) => void;
  children: React.ReactNode;
  className?: string;
  variant?: 'primary' | 'soft' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  testid?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button variant={variant} size={size} className={className} onClick={() => ref.current?.click()}>
        {children}
      </Button>
      <input
        ref={ref}
        type="file"
        accept={ACCEPT}
        hidden
        data-testid={testid}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onFile(f);
        }}
      />
    </>
  );
}

export default function App() {
  const ed = useEditor();
  const { t, err, lang } = useI18n();
  const { theme, toggle: toggleTheme } = useTheme();
  const isDesktop = useIsDesktop();
  const [tab, setTab] = useState<Tab>('image');
  const [tool, setTool] = useState<Tool>('move');
  const [brush, setBrush] = useState(22);
  const [hardness, setHardness] = useState(1);
  const [cropping, setCropping] = useState(false);
  const [audioSel, setAudioSel] = useState('main');
  const [selCaption, setSelCaption] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [publishIntent, setPublishIntent] = useState(false);
  const [help, setHelp] = useState<'how' | 'speaker' | null>(null);
  // Links from the public site: /projects/ opens the library; ?example=1 and ?template=<id> open
  // that sticker, but never silently over an unsaved draft (the visitor is asked first).
  const [libOpen, setLibOpen] = useState(() => /^\/projects\/?$/.test(location.pathname));
  const [incoming, setIncoming] = useState<{ kind: 'example' } | { kind: 'template'; id: string } | { kind: 'remix'; id: string } | null>(() => {
    const q = new URLSearchParams(location.search);
    const id = q.get('template');
    const remix = remixIdFrom(location.search);
    if (remix) return { kind: 'remix', id: remix };
    if (q.get('example') === '1') return { kind: 'example' };
    if (id && TEMPLATES.some((x) => x.id === id)) return { kind: 'template', id };
    return null;
  });
  const [incomingBlocked, setIncomingBlocked] = useState(false);
  const [remixState, setRemixState] = useState<'loading' | 'ready' | 'failed' | null>(null);
  const kc = COMMUNITY_COPY[lang === 'ar' ? 'ar' : 'en'];
  const [tplOpen, setTplOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [typing, setTyping] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [showFields, setShowFields] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const [moreOpen, setMoreOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [backdrop, setBackdropState] = useState<Backdrop>(() => {
    const v = localStorage.getItem(BACKDROP_KEY) as Backdrop | null;
    return v && BACKDROPS.includes(v) ? v : 'checker';
  });
  const setBackdrop = (b: Backdrop) => {
    setBackdropState(b);
    localStorage.setItem(BACKDROP_KEY, b);
  };
  const workRef = useRef<HTMLElement>(null);
  const fullscreen = useFullscreen(workRef);
  const moreRef = useRef<HTMLDivElement>(null);

  // Close the overflow menu on any outside press or Escape.
  useEffect(() => {
    if (!moreOpen) return;
    const down = (e: PointerEvent) => {
      if (!moreRef.current?.contains(e.target as Node)) setMoreOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setMoreOpen(false);
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('keydown', key);
    };
  }, [moreOpen]);

  const runIncoming = useCallback(
    (inc: NonNullable<typeof incoming>) => {
      setIncoming(null);
      setIncomingBlocked(false);
      if (inc.kind === 'example') ed.loadExample(t.example);
      else if (inc.kind === 'remix') {
        setRemixState('loading');
        openRemix(inc.id, ed.loadFile, undefined, ed.settings.lowMemory)
          .then((ok) => setRemixState(ok ? 'ready' : null))
          .catch(() => setRemixState('failed'));
      } else void startTemplate(ed, TEMPLATES.find((x) => x.id === inc.id)!, lang === 'ar' ? 'ar' : 'en');
    },
    [ed, t.example, lang],
  );
  const incomingStarted = useRef(false);
  useEffect(() => {
    if (!incoming || incomingStarted.current) return;
    incomingStarted.current = true;
    // Drop the query so a reload does not open it again.
    const q = new URLSearchParams(location.search);
    q.delete('example');
    q.delete('template');
    q.delete('remix');
    history.replaceState(history.state, '', location.pathname + (q.size ? `?${q}` : '') + location.hash);
    void getDraft()
      .catch(() => null)
      .then((d) => (d ? setIncomingBlocked(true) : runIncoming(incoming)));
  }, [incoming, runIncoming]);

  // A new project starts at fit-to-screen.
  useEffect(() => setZoom(1), [ed.source]);

  const onFile = useCallback((f: File) => void ed.loadFile(f, f.name), [ed]);

  // Keep the focused field visible when the on-screen keyboard resizes the viewport.
  useEffect(() => {
    const vv = window.visualViewport;
    const keep = () => {
      const el = document.activeElement as HTMLElement | null;
      if (el && /INPUT|TEXTAREA/.test(el.tagName)) el.scrollIntoView({ block: 'nearest' });
    };
    vv?.addEventListener('resize', keep);
    window.addEventListener('resize', keep);
    return () => {
      vv?.removeEventListener('resize', keep);
      window.removeEventListener('resize', keep);
    };
  }, []);

  // Clipboard paste of images or videos.
  useEffect(() => {
    const h = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const file = [...(e.clipboardData?.files ?? [])][0];
      if (file) {
        e.preventDefault();
        onFile(file);
      }
    };
    window.addEventListener('paste', h);
    return () => window.removeEventListener('paste', h);
  }, [onFile]);

  // Undo/redo shortcuts.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) ed.redo();
        else ed.undo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        ed.redo();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [ed]);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (f) onFile(f);
  };

  const doSave = async () => {
    const id = await ed.save(t.untitled);
    if (id) {
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2200);
    }
  };

  const convert = async () => {
    const pv = ed.pendingVideo;
    if (!pv) return;
    ed.setError(null);
    ed.setBusy('convert');
    try {
      const f = await transcodeToH264(pv.file, ed.settings.lowMemory, () => undefined);
      ed.setBusy(null);
      await ed.loadFile(f, pv.name.replace(/\.[^.]+$/, '') + '.mp4');
    } catch (e) {
      ed.setError(toAppError(e, 'video-codec'));
    } finally {
      ed.setBusy(null);
    }
  };

  const busyLabel = ed.busy === 'saving' ? t.save : ed.busy === 'convert' ? t.converting : ed.busy === 'extract' ? t.extractAudio : t.loading;

  const themeButton = (
    <IconButton label={theme === 'dark' ? t.toLight : t.toDark} onClick={toggleTheme} data-testid="theme-toggle">
      {theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}
    </IconButton>
  );
  const pwa = useSyncExternalStore(subscribePwa, getPwa, getPwaServer);
  const menuItem = (icon: React.ReactNode, label: string, onClick: () => void, testid?: string) => (
    <button
      type="button"
      role="menuitem"
      className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-start text-[15px] font-bold hover:bg-paper-2"
      onClick={() => {
        setMoreOpen(false);
        onClick();
      }}
      data-testid={testid}
    >
      {icon}
      {label}
    </button>
  );

  const header = (
    <header className="pt-safe relative z-30 flex items-center gap-2 border-b border-line bg-paper/90 px-3 py-2 backdrop-blur lg:px-4">
      <a href={lang === 'ar' ? '/' : '/en/'} className="-m-1 flex min-h-11 min-w-11 items-center gap-2 rounded-xl p-1" aria-label={t.homePage} data-testid="studio-home">
        <Logo size={34} />
        <div className="hidden leading-tight sm:block">
          <div className="text-lg font-extrabold">{t.appName}</div>
          <div className="text-[11px] text-mute">{t.tagline}</div>
        </div>
      </a>
      {ed.source && (
        <input
          value={ed.name}
          onChange={(e) => ed.setName(e.target.value)}
          placeholder={t.untitled}
          aria-label={t.projectName}
          className="mx-1 h-10 min-w-0 flex-1 rounded-xl bg-transparent px-2 font-bold hover:bg-paper-2 focus:bg-surface sm:max-w-64"
        />
      )}
      <div className="ms-auto flex items-center">
        {ed.source && (
          <>
            <IconButton label={t.undo} onClick={ed.undo} disabled={!ed.canUndo} data-testid="undo">
              <Undo2 size={20} />
            </IconButton>
            <IconButton label={t.redo} onClick={ed.redo} disabled={!ed.canRedo} data-testid="redo">
              <Redo2 size={20} />
            </IconButton>
            <Button size="sm" variant="ghost" onClick={doSave} data-testid="save" aria-label={t.save}>
              <Save size={18} />
              <span className="hidden sm:inline">{savedFlash ? '✓' : t.save}</span>
            </Button>
          </>
        )}
        {isDesktop || !ed.source ? (
          <>
            {ed.source && (
              <IconButton label={t.newProject} onClick={ed.closeProject} data-testid="new-project">
                <Plus size={20} />
              </IconButton>
            )}
            <IconButton label={t.templates} onClick={() => setTplOpen(true)} data-testid="open-templates">
              <LayoutTemplate size={20} />
            </IconButton>
            <IconButton label={t.library} onClick={() => setLibOpen(true)} data-testid="open-library">
              <FolderOpen size={20} />
            </IconButton>
            {themeButton}
            <IconButton label={t.settings} onClick={() => setSettingsOpen(true)} data-testid="open-settings">
              <Settings size={20} />
            </IconButton>
          </>
        ) : (
          <div ref={moreRef} className="relative">
            <IconButton label={t.more} onClick={() => setMoreOpen((v) => !v)} aria-haspopup="menu" aria-expanded={moreOpen} data-testid="more-menu">
              <MoreVertical size={20} />
            </IconButton>
            {moreOpen && (
              <div role="menu" className="rise absolute end-0 top-full z-50 mt-1 w-56 rounded-2xl border border-line bg-surface p-1.5 shadow-2xl">
                {menuItem(<Plus size={18} />, t.newProject, ed.closeProject, 'new-project')}
                {menuItem(<LayoutTemplate size={18} />, t.templates, () => setTplOpen(true), 'open-templates')}
                {menuItem(<FolderOpen size={18} />, t.library, () => setLibOpen(true), 'open-library')}
                {menuItem(theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />, theme === 'dark' ? t.toLight : t.toDark, toggleTheme, 'theme-toggle')}
                {menuItem(<Settings size={18} />, t.settings, () => setSettingsOpen(true), 'open-settings')}
                {pwa.canInstall && menuItem(<MonitorDown size={18} />, t.installApp, () => void promptInstall(), 'install-app')}
                {!pwa.canInstall && !pwa.installed && isIOS() && menuItem(<MonitorDown size={18} />, t.installIos, () => location.assign((lang === 'ar' ? '/guide/' : '/en/guide/') + '#install'), 'install-ios')}
              </div>
            )}
          </div>
        )}
        {ed.source && isDesktop && (
          <Button variant="primary" size="md" className="ms-2" onClick={() => setExportOpen(true)} data-testid="primary-export">
            <MessageCircle size={20} /> {t.primary}
          </Button>
        )}
      </div>
    </header>
  );

  const toasts = (
    <div className="pointer-events-none fixed inset-x-0 top-16 z-40 flex flex-col items-center gap-2 px-3">
      {ed.error && (
        <div role="alert" className="rise pointer-events-auto flex max-w-xl items-start gap-3 rounded-2xl bg-ink px-4 py-3 text-white shadow-xl" data-testid="error-toast">
          <span className="flex-1 text-[15px] leading-relaxed">{err(ed.error.code)}</span>
          {ed.error.code === 'video-codec' && ed.pendingVideo && (
            <Button size="sm" variant="primary" onClick={convert} data-testid="convert-video">
              {t.convertLocally}
            </Button>
          )}
          <IconButton dark label={t.close} onClick={() => ed.setError(null)}>
            <X size={18} />
          </IconButton>
        </div>
      )}
      {pwa.updateReady && (
        <div role="status" className="rise pointer-events-auto flex max-w-xl items-center gap-3 rounded-2xl bg-ink px-4 py-3 text-white shadow-xl" data-testid="update-ready">
          <RefreshCw size={18} className="shrink-0 text-mint" />
          <span className="flex-1 text-[15px] leading-relaxed">
            {t.updateReady} <span className="text-white/70">{t.updateNote}</span>
          </span>
          <Button size="sm" variant="primary" onClick={applyUpdate} data-testid="apply-update">
            {t.updateNow}
          </Button>
          <IconButton dark label={t.close} onClick={dismissUpdate}>
            <X size={18} />
          </IconButton>
        </div>
      )}
      {savedFlash && (
        <div role="status" className="rise rounded-2xl bg-mint px-4 py-2 font-bold text-on-mint shadow-lg">
          {t.saved}
        </div>
      )}
      {remixState === 'ready' && (
        <div role="status" className="rise flex max-w-md items-start gap-2 rounded-2xl border border-line bg-surface px-4 py-2 text-sm shadow-lg" data-testid="remix-ready">
          <span>{kc.remixReady}</span>
          <IconButton label={t.close} onClick={() => setRemixState(null)}>
            <X size={16} />
          </IconButton>
        </div>
      )}
      {ed.busy && (
        <div role="status" className="rise flex items-center gap-2 rounded-2xl border border-line bg-surface px-4 py-2 font-bold shadow-lg" data-testid="busy">
          <Loader2 size={18} className="animate-spin" /> {busyLabel}
        </div>
      )}
    </div>
  );

  const modals = (
    <>
      <ExportSheet
        open={exportOpen}
        publishIntent={publishIntent}
        onClose={() => {
          setExportOpen(false);
          setPublishIntent(false);
        }}
        onOpenAudio={() => setTab('audio')}
      />
      {/* A confirmed publication keeps running when the sheet closes; the sheet shows it while open. */}
      <PublishStatus hidden={exportOpen} />
      <HelpModals which={help} onClose={() => setHelp(null)} />
      <Library
        open={libOpen}
        onClose={() => setLibOpen(false)}
        onPublish={() => {
          setPublishIntent(true);
          setExportOpen(true);
        }}
      />
      <TemplatesSheet open={tplOpen} onClose={() => setTplOpen(false)} />
      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <ChatPreview open={chatOpen} onClose={() => setChatOpen(false)} />
    </>
  );

  const dropLayer = dragging && (
    <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-mint/30 backdrop-blur-sm">
      <div className="rounded-3xl bg-surface px-8 py-6 text-xl font-extrabold shadow-2xl">{t.dropHere}</div>
    </div>
  );

  const shell = (children: React.ReactNode) => (
    <div
      className="flex h-dvh flex-col overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        if (e.dataTransfer.types.includes('Files')) setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={onDrop}
    >
      {header}
      {children}
      {toasts}
      {modals}
      {dropLayer}
    </div>
  );

  if (!ed.source) {
    return shell(
      <main className="flex flex-1 flex-col items-center justify-center gap-6 overflow-y-auto px-6 py-10 text-center">
        <div className="rise flex flex-col items-center gap-3">
          <Logo size={84} />
          <h1 className="text-3xl font-extrabold">{t.appName}</h1>
          <p className="text-ink-2">{t.tagline}</p>
        </div>
        <div className="rise flex w-full max-w-sm flex-col gap-3">
          <FilePickButton onFile={onFile} testid="file-input" className="w-full">
            <ImagePlus size={22} /> {t.pickFile}
          </FilePickButton>
          <p className="text-sm text-mute">{t.pickHint}</p>
          <div className="flex justify-center gap-2">
            <Button size="sm" variant="ghost" onClick={() => ed.loadExample(t.example)} data-testid="try-example">
              <Sparkles size={16} /> {t.tryExample}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setTplOpen(true)} data-testid="start-templates">
              <LayoutTemplate size={16} /> {t.templates}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setLibOpen(true)}>
              <FolderOpen size={16} /> {t.library}
            </Button>
          </div>
        </div>
        {incoming && incomingBlocked && (
          <div role="alertdialog" aria-labelledby="incoming-title" className="rise flex w-full max-w-md flex-col gap-2 rounded-2xl border border-line bg-surface p-3 text-start" data-testid="incoming-confirm">
            <div id="incoming-title" className="font-bold">
              {t.linkOpenTitle.replace('{name}', incoming.kind === 'example' ? t.tryExample : incoming.kind === 'remix' ? kc.remixOpen : (lang === 'ar' ? TEMPLATES.find((x) => x.id === incoming.id)?.nameAr : TEMPLATES.find((x) => x.id === incoming.id)?.nameEn) ?? '')}
            </div>
            <p className="text-sm text-ink-2">{t.linkOpenBody}</p>
            <div className="flex gap-2">
              <Button size="sm" variant="primary" onClick={() => runIncoming(incoming)} data-testid="incoming-open">
                {t.linkOpenAnyway}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setIncoming(null)} data-testid="incoming-later">
                {t.linkLater}
              </Button>
            </div>
          </div>
        )}
        {remixState === 'loading' && (
          <p role="status" className="flex items-center gap-2 text-sm" data-testid="remix-loading">
            <Loader2 size={16} className="animate-spin" /> {kc.remixLoading}
          </p>
        )}
        {remixState === 'failed' && (
          <p role="alert" className="max-w-md rounded-2xl border border-warn/40 bg-warn/5 p-3 text-sm" data-testid="remix-failed">
            {kc.remixFailed}
          </p>
        )}
        <StartExtras onLibrary={() => setLibOpen(true)} />
        <p className="max-w-sm text-xs text-mute">{t.privacyBody}</p>
      </main>,
    );
  }

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: 'image', label: t.toolMedia, icon: <ImageIcon size={20} /> },
    { id: 'background', label: t.toolBackground, icon: <SwatchBook size={20} /> },
    { id: 'effects', label: t.toolEffects, icon: <Sparkle size={20} /> },
    { id: 'text', label: t.tabText, icon: <Type size={20} /> },
    { id: 'elements', label: t.toolElements, icon: <Shapes size={20} /> },
    { id: 'audio', label: t.tabAudio, icon: <Volume2 size={20} /> },
    { id: 'layers', label: t.layers, icon: <Layers size={20} /> },
  ];
  const openTab = (id: Tab) => {
    setTab(id);
    setPanelOpen(true);
  };

  const addText = () => {
    const c = makeCaption(lang, ed.edit.captions.length);
    ed.setEdit((e) => ({ ...e, captions: [...e.captions, c] }));
    setSelCaption(c.id);
  };

  const tabButton = (x: (typeof tabs)[number], rail: boolean) => (
    <button
      key={x.id}
      role="tab"
      type="button"
      id={`tab-${x.id}`}
      aria-selected={tab === x.id}
      aria-controls={`panel-${x.id}`}
      onClick={(e) => {
        openTab(x.id);
        if (!rail) e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      }}
      data-testid={`tab-${x.id}`}
      title={x.label}
      className={cx(
        'flex items-center justify-center rounded-2xl font-bold transition-colors',
        rail ? 'min-h-16 w-full flex-col gap-1 text-[12px]' : 'min-h-12 flex-col gap-0.5 text-[12px]',
        tab === x.id ? 'bg-mint-soft text-ink' : 'text-ink-2 hover:bg-paper-2',
      )}
    >
      <span className={cx('flex h-8 w-8 items-center justify-center rounded-xl', tab === x.id && 'bg-mint text-on-mint')}>{x.icon}</span>
      {x.label}
    </button>
  );

  const panel = (
    <div
      role="tabpanel"
      id={`panel-${tab}`}
      aria-labelledby={`tab-${tab}`}
      onFocus={(e) => setTyping(/INPUT|TEXTAREA/.test((e.target as HTMLElement).tagName) && (e.target as HTMLInputElement).type !== 'range')}
      onBlur={() => setTyping(false)}
    >
      {tab === 'image' && <ImagePanel onCrop={() => setCropping(true)} />}
      {tab === 'background' && <BackgroundPanel brush={{ tool, setTool, brush, setBrush, hardness, setHardness }} autoRemove={<AutoRemove />} />}
      {tab === 'effects' && <EffectsPanel />}
      {tab === 'elements' && <ElementsPanel selected={selCaption} setSelected={setSelCaption} />}
      {tab === 'audio' && <AudioPanel selected={audioSel} setSelected={setAudioSel} />}
      {tab === 'text' && <TextPanel selected={selCaption} setSelected={setSelCaption} />}
      {tab === 'layers' && <LayersPanel selected={selCaption} setSelected={setSelCaption} onAddText={addText} />}
    </div>
  );

  const helpLinks = (
    <div className="flex flex-wrap justify-center gap-x-3 text-sm">
      <button type="button" className="min-h-10 font-bold text-ink-2 underline decoration-mint-2 decoration-2 underline-offset-4" onClick={() => setHelp('how')} data-testid="help-how">
        {t.howToSend}
      </button>
      <button type="button" className="min-h-10 font-bold text-ink-2 underline decoration-mint-2 decoration-2 underline-offset-4" onClick={() => setHelp('speaker')} data-testid="help-speaker">
        {t.noSpeaker}
      </button>
    </div>
  );

  // The eraser/restore brush belongs to the Background tool; elsewhere the canvas always moves and selects.
  const stageTool: Tool = tab === 'background' ? tool : 'move';
  const kindOf = (id: string) => ed.edit.captions.find((c) => c.id === id)?.kind ?? 'text';
  const selectLayer = (id: string | null) => {
    setSelCaption(id);
    if (id && tab !== 'layers') openTab(kindOf(id) === 'text' ? 'text' : 'elements');
  };
  const stage = (
    <Stage
      tool={stageTool}
      brush={brush}
      hardness={hardness}
      backdrop={backdrop}
      selectedCaption={selCaption}
      onSelectCaption={selectLayer}
      onEditCaption={(id) => {
        setSelCaption(id);
        if (kindOf(id) !== 'text') return openTab('elements');
        openTab('text');
        requestCaptionEdit(id);
      }}
    />
  );

  const replaceButton = (
    <FilePickButton onFile={onFile} variant="ghost" size="sm" className="text-white hover:bg-white/10">
      <ImagePlus size={18} />
      <span className="sr-only">{t.replaceMedia}</span>
    </FilePickButton>
  );
  const chatButton = (
    <IconButton dark label={t.chatPreview} onClick={() => setChatOpen(true)} data-testid="open-chat-preview">
      <MessageCircle size={20} />
    </IconButton>
  );

  if (isDesktop) {
    const current = tabs.find((x) => x.id === tab)!;
    return shell(
      <div className="grid min-h-0 flex-1 grid-cols-[88px_minmax(320px,360px)_1fr]">
        <nav role="tablist" aria-label={t.tools} aria-orientation="vertical" className="flex flex-col gap-1 overflow-y-auto border-e border-line bg-paper p-2">
          {tabs.map((x) => tabButton(x, true))}
        </nav>
        <aside className="flex min-h-0 flex-col border-e border-line bg-paper" aria-label={current.label}>
          <h2 className="px-4 pt-4 text-base font-extrabold">{current.label}</h2>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{panel}</div>
          <div className="flex flex-col gap-1 border-t border-line p-3">
            {helpLinks}
            <p className="text-center text-xs text-mute">{t.unsavedNote}</p>
          </div>
        </aside>
        <main ref={workRef} className="flex min-h-0 min-w-0 flex-col gap-3 bg-stage p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CanvasToolbar zoom={zoom} setZoom={setZoom} backdrop={backdrop} setBackdrop={setBackdrop} fullscreen={fullscreen} />
            <div className="flex items-center">
              {chatButton}
              {replaceButton}
            </div>
          </div>
          <div className="min-h-0 flex-1">{cropping ? <CropEditor onDone={() => setCropping(false)} /> : <CanvasViewport zoom={zoom}>{stage}</CanvasViewport>}</div>
          <Transport />
          <Timeline
            selected={selCaption}
            onSelect={selectLayer}
            audioSelected={audioSel}
            onSelectAudio={(id) => {
              setAudioSel(id);
              openTab('audio');
            }}
          />
        </main>
      </div>,
    );
  }

  const cycleBackdrop = () => setBackdrop(BACKDROPS[(BACKDROPS.indexOf(backdrop) + 1) % BACKDROPS.length]);
  const backdropLabel = {
    checker: t.bgChecker,
    dark: t.bgDark,
    light: t.bgLight,
  }[backdrop];

  return shell(
    <>
      <section className={cx('flex flex-col gap-1.5 bg-stage px-3 pb-2 pt-2', !panelOpen && 'min-h-0 flex-1')}>
        <div className={cx('mx-auto w-full transition-[height]', typing ? 'h-[22dvh]' : cropping ? 'h-[60dvh]' : panelOpen ? 'h-[min(calc(100vw-1.5rem),33dvh)]' : 'min-h-0 flex-1')}>
          {cropping ? (
            <CropEditor onDone={() => setCropping(false)} />
          ) : (
            <CanvasViewport zoom={1} padding={0}>
              {stage}
            </CanvasViewport>
          )}
        </div>
        {!typing && (
          <div className="flex items-center justify-between gap-1">
            <Transport compact />
            <div className="flex items-center">
              <IconButton dark label={`${t.previewBg}: ${backdropLabel}`} onClick={cycleBackdrop} data-testid="backdrop-cycle">
                <Grid2x2 size={19} />
              </IconButton>
              {chatButton}
              <IconButton dark label={t.duration} active={showFields} onClick={() => setShowFields((v) => !v)} data-testid="fields-toggle">
                <Timer size={20} />
              </IconButton>
              {replaceButton}
            </div>
          </div>
        )}
        {!typing && <Timeline compact />}
        {showFields && !typing && (
          <div className="pb-1">
            <TrimFields />
          </div>
        )}
      </section>
      <div className="flex items-center gap-1 border-b border-line bg-paper px-2 py-1">
        <div role="tablist" aria-label={t.tools} className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none] [&>*]:min-w-[68px] [&>*]:flex-1">
          {tabs.map((x) => tabButton(x, false))}
        </div>
        <IconButton label={panelOpen ? t.hidePanel : t.showPanel} onClick={() => setPanelOpen((v) => !v)} aria-expanded={panelOpen} data-testid="panel-toggle">
          {panelOpen ? <ChevronDown size={20} /> : <ChevronUp size={20} />}
        </IconButton>
      </div>
      {panelOpen && (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {panel}
          <div className="mt-6">{helpLinks}</div>
        </div>
      )}
      {!typing && (
        <div className="pb-safe border-t border-line bg-paper/95 px-3 pt-2 backdrop-blur">
          <Button variant="primary" size="lg" className="w-full" onClick={() => setExportOpen(true)} data-testid="primary-export">
            <MessageCircle size={22} /> {t.primary}
          </Button>
        </div>
      )}
    </>,
  );
}
