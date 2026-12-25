import { useStore } from '../store';
import type { Book } from '../types';
import { AuthError, explainAuthError } from './auth';
import { db, kvSet } from './db';
import { extractMeta } from './epubMeta';
import { crawl, getDownloadUrl, GraphError, resolveRoot, type RemoteBook } from './graph';
import { guessFromFileName } from './util';
import { blobSource, httpSource } from './zip';

const bookId = (r: RemoteBook) => `${r.driveId}!${r.itemId}`;
let syncing: Promise<void> | null = null;

function describe(e: unknown): string {
  if (e instanceof AuthError) return explainAuthError(e);
  if (e instanceof GraphError) {
    if (e.status === 401) return 'Prieigos raktas atmestas. Prisijunkite iš naujo.';
    if (e.status === 403) return `„Microsoft“ neleido pasiekti aplanko (${e.code}). Patikrinkite, ar ši paskyra turi prieigą.`;
    return e.message;
  }
  if (e instanceof TypeError) return 'Nepavyko pasiekti „Microsoft“ – patikrinkite interneto ryšį.';
  return String((e as Error)?.message || e);
}

/**
 * Incremental synchronisation: lists the remote folder, then only adds new files,
 * re-reads changed ones (eTag) and drops removed ones. Existing metadata, covers,
 * reading progress and cached books are left untouched.
 */
export function syncLibrary(opts: { force?: boolean } = {}): Promise<void> {
  if (syncing) return syncing;
  const s = useStore.getState();
  s.setSync({ phase: 'syncing', message: 'Jungiamasi prie „OneDrive“…', scanned: 0 });
  syncing = (async () => {
    try {
      const root = await resolveRoot(opts.force);
      useStore.getState().setSync({ message: 'Skaitomas knygų sąrašas…' });
      const remote = await crawl(root, (n) => useStore.getState().setSync({ scanned: n }));
      const st = useStore.getState();
      const seen = new Set<string>();
      const upserts: Book[] = [];
      let fresh = 0;
      for (const r of remote) {
        const id = bookId(r);
        seen.add(id);
        const old = st.byId.get(id);
        const base = {
          source: 'graph' as const,
          driveId: r.driveId,
          itemId: r.itemId,
          fileName: r.name,
          path: r.path,
          size: r.size,
          webUrl: r.webUrl,
          modifiedAt: r.modifiedAt,
          eTag: r.eTag,
        };
        if (!old) {
          fresh++;
          upserts.push({ id, ...base, ...guessFromFileName(r.name), addedAt: r.createdAt ? Date.parse(r.createdAt) : Date.now(), meta: 'pending' });
        } else if (old.eTag !== r.eTag || old.fileName !== r.name || old.path !== r.path || old.webUrl !== r.webUrl) {
          const contentChanged = old.eTag !== r.eTag;
          upserts.push({ ...old, ...base, meta: contentChanged ? 'pending' : old.meta });
          if (contentChanged) {
            const d = await db();
            await d.delete('files', id);
            await d.delete('locations', id);
          }
        }
      }
      const removed = st.books.filter((b) => b.source === 'graph' && b.driveId === root.driveId && !seen.has(b.id)).map((b) => b.id);
      await st.applyBooks(upserts, removed);
      const lastSyncAt = Date.now();
      await kvSet('lastSyncAt', lastSyncAt);
      const wasEmpty = st.books.length === 0;
      useStore.getState().setSync({ phase: 'idle', message: undefined, lastSyncAt, newCount: wasEmpty ? 0 : fresh });
      if (fresh && !wasEmpty) useStore.getState().showToast(`Rasta naujų knygų: ${fresh}`);
      void runMetadataQueue();
    } catch (e) {
      console.warn('[sync]', e);
      useStore.getState().setSync({ phase: 'error', message: describe(e) });
    } finally {
      syncing = null;
    }
  })();
  return syncing;
}

let metaRun = false;

/** Background queue: reads title/author/cover for books that lack them, 3 at a time. */
export async function runMetadataQueue(retryErrors = false): Promise<void> {
  if (metaRun) return;
  metaRun = true;
  const store = useStore;
  try {
    const d = await db();
    const offline = new Set(await d.getAllKeys('files'));
    const queue = store
      .getState()
      .books.filter((b) => (b.meta === 'pending' || (retryErrors && b.meta === 'error')) && (b.source === 'graph' || offline.has(b.id)))
      .sort((a, b) => b.addedAt - a.addedAt);
    if (!queue.length) return;
    store.getState().setSync({ metaPending: queue.length, metaRunning: true });

    let pending: Book[] = [];
    let remaining = queue.length;
    let stop = false;
    const flush = async () => {
      const batch = pending;
      pending = [];
      if (batch.length) await store.getState().applyBooks(batch);
      store.getState().setSync({ metaPending: remaining });
    };
    const timer = window.setInterval(flush, 1200);

    let i = 0;
    const worker = async () => {
      while (i < queue.length && !stop) {
        const book = queue[i++];
        if (!navigator.onLine && !offline.has(book.id)) {
          stop = true;
          break;
        }
        try {
          const cached = offline.has(book.id) ? await d.get('files', book.id) : undefined;
          const src = cached ? blobSource(cached.blob) : await httpSource(await getDownloadUrl(book.driveId!, book.itemId!), book.size);
          const { fields, cover } = await extractMeta(src);
          if (cover) await d.put('covers', cover, book.id);
          const cur = store.getState().byId.get(book.id);
          if (cur) pending.push({ ...cur, ...fields, hasCover: !!cover, meta: 'done' });
        } catch (e) {
          if (e instanceof AuthError || (e instanceof GraphError && e.status === 401)) {
            stop = true; // signed out: keep the book "pending" and resume after next sign-in
            break;
          }
          if (e instanceof TypeError && !navigator.onLine) {
            stop = true;
            break;
          }
          console.warn('[meta]', book.fileName, e);
          const cur = store.getState().byId.get(book.id);
          if (cur) pending.push({ ...cur, meta: 'error' });
        }
        remaining--;
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    clearInterval(timer);
    await flush();
  } finally {
    metaRun = false;
    const left = useStore.getState().books.filter((b) => b.meta === 'pending' && b.source === 'graph').length;
    useStore.getState().setSync({ metaRunning: false, metaPending: left });
  }
}

/** Called on start-up and whenever the app returns to the foreground. */
export function maybeAutoSync(maxAgeMin = 20) {
  const s = useStore.getState();
  if (!s.account || !navigator.onLine) return;
  const age = Date.now() - (s.sync.lastSyncAt || 0);
  if (age > maxAgeMin * 60_000) void syncLibrary();
  else void runMetadataQueue();
}
