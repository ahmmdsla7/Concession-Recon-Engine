import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { I18nProvider } from './i18n.tsx';
import { SoundProvider } from './sound.tsx';
import { ThemeProvider } from './theme.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <ThemeProvider>
      <SoundProvider>
        <I18nProvider>
          <App />
        </I18nProvider>
      </SoundProvider>
    </ThemeProvider>
  </ErrorBoundary>,
);
