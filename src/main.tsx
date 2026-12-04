import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { AccessGate } from './components/access/AccessGate';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AccessGate>{(session, refresh) => <App session={session} refreshSession={refresh} />}</AccessGate>
  </StrictMode>
);
