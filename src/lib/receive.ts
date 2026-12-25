import { loadConfig, parseFolderUrl } from '../config';
import { useStore } from '../store';
import { importCatalog } from './catalog';
import { libraryOrigin } from './library';

/**
 * Direct hand-over: the export scripts can open „Lentyna#import“ and post the exported file
 * to it instead of downloading it. Accepted only from the window that opened this one, and
 * only if its origin is the library server or OneDrive host saved in Nustatymai.
 */
export function receiveImport() {
  if (location.hash !== '#import' || !window.opener) return;
  history.replaceState(history.state, '', location.pathname);
  const folder = parseFolderUrl(loadConfig().folderUrl);
  const allowed = [libraryOrigin(), folder ? `https://${folder.host}` : ''].filter(Boolean);
  const { showToast } = useStore.getState();
  window.addEventListener('message', async (e) => {
    if (e.source !== window.opener || e.data?.type !== 'lentyna-import' || !(e.data.file instanceof Blob)) return;
    if (!allowed.includes(e.origin)) return showToast('Importas atmestas: ši svetainė neįrašyta nustatymuose.');
    let msg: string;
    try {
      const r = await importCatalog(new File([e.data.file], 'import'), (n, t) => showToast(`Įkeliami viršeliai: ${n} / ${t}`));
      msg = `Pridėta ${r.added}, atnaujinta ${r.updated}${r.covers ? `, viršelių ${r.covers}` : ''}`;
    } catch (err) {
      msg = `Importas nepavyko: ${(err as Error).message}`;
    }
    showToast(msg);
    (e.source as Window).postMessage({ type: 'lentyna-done', msg }, e.origin);
  });
  for (const o of allowed) (window.opener as Window).postMessage({ type: 'lentyna-ready' }, o);
}
