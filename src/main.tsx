import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { Welcome } from './components/Welcome';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Welcome>{(me, signOut) => <App me={me} onSignOut={signOut} />}</Welcome>
  </StrictMode>
);
