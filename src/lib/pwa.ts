// Progressive web app glue shared by the site and the studio: service-worker registration, the
// "new version ready" signal, and the install prompt (Chromium) / Add-to-Home-Screen hints (iOS).
// Installing gives no special WhatsApp access: it is the same website in its own window.

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export interface PwaState {
  /** A new version is installed and waiting for the user to apply it. */
  updateReady: boolean;
  /** The browser offered an install prompt we can show from a tap. */
  canInstall: boolean;
  /** Running as an installed app. */
  installed: boolean;
}

let state: PwaState = { updateReady: false, canInstall: false, installed: false };
let waiting: ServiceWorker | null = null;
let deferred: InstallPromptEvent | null = null;
let started = false;
const subs = new Set<() => void>();
const set = (p: Partial<PwaState>) => {
  state = { ...state, ...p };
  subs.forEach((f) => f());
};

export const getPwa = () => state;
export const subscribePwa = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};
const serverState: PwaState = { updateReady: false, canInstall: false, installed: false };
export const getPwaServer = () => serverState;

export function isStandalone() {
  return typeof window !== 'undefined' && (matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
}

export function isIOS() {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** Call once per page. `studio` asks the worker to keep the editor's files for offline use. */
export function startPwa({ studio = false } = {}) {
  if (started || typeof window === 'undefined') return;
  started = true;
  set({ installed: isStandalone() });

  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    set({ canInstall: true });
  });
  addEventListener('appinstalled', () => {
    deferred = null;
    set({ canInstall: false, installed: true });
  });

  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  let reloading = false;
  sw.addEventListener('message', (e) => {
    if (e.data === 'studio-cached') document.documentElement.dataset.offlineReady = '';
  });
  sw.addEventListener('controllerchange', () => {
    // Only after the user chose "Update" (applyUpdate); a first install never reloads the page.
    if (!applying || reloading) return;
    reloading = true;
    location.reload();
  });

  const watch = (reg: ServiceWorkerRegistration) => {
    // Offer an update only when a different version is waiting behind the one in control (some
    // browsers briefly report an identical worker as waiting).
    const version = (w: ServiceWorker) =>
      new Promise<string>((res) => {
        const ch = new MessageChannel();
        const timer = setTimeout(() => res(''), 3000);
        ch.port1.onmessage = (e) => {
          clearTimeout(timer);
          res(String(e.data));
        };
        w.postMessage('version', [ch.port2]);
      });
    const offer = async (w: ServiceWorker | null) => {
      const active = reg.active;
      if (!w || !sw.controller || !active || active === w) return;
      const [a, b] = await Promise.all([version(active), version(w)]);
      if (!a || !b || a === b || reg.waiting !== w) return;
      waiting = w;
      set({ updateReady: true });
    };
    void offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => void (w.state === 'installed' && offer(w)));
    });
  };

  const register = () =>
    sw
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        watch(reg);
        if (studio) void sw.ready.then((r) => r.active?.postMessage('cache-studio'));
        // Look for a new version when the user comes back to the tab (at most every 30 min).
        let last = Date.now();
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible' && Date.now() - last > 30 * 60_000) {
            last = Date.now();
            void reg.update().catch(() => {});
          }
        });
      })
      .catch(() => {
        /* no offline support in this browser; the site still works online */
      });
  if (document.readyState === 'complete') register();
  else addEventListener('load', register, { once: true });
}

let applying = false;
/** Activate the waiting version and reload. The studio's draft is autosaved, and the editor still
 * asks before leaving if there is an unsaved change. */
export function applyUpdate() {
  if (!waiting) return;
  applying = true;
  waiting.postMessage('skip-waiting');
}

export function dismissUpdate() {
  set({ updateReady: false });
}

/** Must be called from a tap. */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferred) return 'unavailable';
  const e = deferred;
  deferred = null;
  set({ canInstall: false });
  try {
    await e.prompt();
    return (await e.userChoice).outcome;
  } catch {
    return 'unavailable';
  }
}
