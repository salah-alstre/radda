import { Component, type ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';
import { useI18n } from '../i18n';

// An unexpected render error used to leave a blank page. Now the user sees what happened and a
// way back: the open project is autosaved as a draft, so reloading offers to continue it.

function CrashScreen({ error }: { error: Error }) {
  const { t } = useI18n();
  return (
    <main role="alert" className="flex h-dvh flex-col items-center justify-center gap-4 p-6 text-center" data-testid="crash-screen">
      <h1 className="text-2xl font-extrabold">{t.crashTitle}</h1>
      <p className="max-w-md text-ink-2">{t.crashBody}</p>
      <button type="button" onClick={() => location.reload()} className="inline-flex min-h-12 items-center gap-2 rounded-2xl bg-mint px-5 font-bold text-on-mint" data-testid="crash-reload">
        <RotateCcw size={18} /> {t.crashReload}
      </button>
      <details className="max-w-md text-xs text-mute">
        <summary className="cursor-pointer">{t.crashDetails}</summary>
        <pre className="ltr mt-2 whitespace-pre-wrap text-start">{error.message}</pre>
      </details>
    </main>
  );
}

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    console.error('Radda crashed:', error);
  }
  render() {
    return this.state.error ? <CrashScreen error={this.state.error} /> : this.props.children;
  }
}
