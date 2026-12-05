import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { AccessGate } from './components/access/AccessGate';

// Installable app: the service worker runs in production builds only, so development always loads fresh code.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => undefined));
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AccessGate>{(session, refresh) => <App session={session} refreshSession={refresh} />}</AccessGate>
  </StrictMode>
);
