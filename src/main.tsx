import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { App } from './App';
import { installFonts } from './fonts';
import './index.css';
import { explainAuthError, initAuth } from './lib/auth';
import { maybeSyncLibrary } from './lib/library';
import { receiveImport } from './lib/receive';
import { maybeAutoSync } from './lib/sync';
import { initNav } from './nav';
import { useStore } from './store';

interface InstallEvent extends Event {
  prompt(): Promise<void>;
}
export const installPrompt: { event: InstallEvent | null } = { event: null };
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt.event = e as InstallEvent;
  window.dispatchEvent(new Event('lentyna-install'));
});

installFonts();
initNav();
registerSW({ immediate: true });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

(async () => {
  const store = useStore.getState();
  // The local library is shown immediately; Microsoft sign-in state resolves in parallel.
  const local = store.init();
  try {
    const account = await initAuth();
    await local;
    if (account) useStore.getState().setAccount({ username: account.username, name: account.name });
  } catch (e) {
    await local;
    useStore.getState().setSync({ phase: 'error', message: explainAuthError(e) });
  }
  maybeAutoSync();
  receiveImport();
  void maybeSyncLibrary();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') maybeAutoSync();
  });
  window.addEventListener('online', () => maybeAutoSync());
})();
