import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { initSilentPlatformAdapter } from './utils/platformAdapter.ts';
import './index.css';

// Silently detect OS, browser, and device profile to tune layout & playback cross-platform
initSilentPlatformAdapter();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
