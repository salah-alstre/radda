import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { I18nProvider } from './i18n';
import { EditorProvider } from './state/editor';
import { ErrorBoundary } from './components/ErrorBoundary';
import { startPwa } from './lib/pwa';

startPwa({ studio: true });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <ErrorBoundary>
        <EditorProvider>
          <App />
        </EditorProvider>
      </ErrorBoundary>
    </I18nProvider>
  </StrictMode>,
);
