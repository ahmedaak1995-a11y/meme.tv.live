import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { initSilentPlatformAdapter } from './utils/platformAdapter.ts';
import './index.css';

// Silently detect OS, browser, and device profile to tune layout & playback cross-platform
initSilentPlatformAdapter();

// Register lightweight shell service worker for PWA / Android TV installability
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {
      // Non-fatal in preview iframes or restricted environments
    });
  });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
