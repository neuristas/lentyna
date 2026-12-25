import { create } from 'zustand';
import { db, kvGet, kvSet, putBooks, deleteBooks, cachedFileIds } from './lib/db';
import { norm, uid } from './lib/util';
import type { AppPrefs, Book, BookState, Collection, SyncStatus } from './types';

const DEFAULT_PREFS: AppPrefs = { theme: 'system', view: 'grid', sort: 'title', keepOffline: true };

interface Store {
  ready: boolean;
  books: Book[];
  byId: Map<string, Book>;
  /** Pre-normalised "title author file" strings for instant local search. */
  haystack: Map<string, string>;
  states: Record<string, BookState>;
  collections: Collection[];
  prefs: AppPrefs;
  sync: SyncStatus;
  account: { username: string; name?: string } | null;
  online: boolean;
  offlineIds: Set<string>;
  toast: string | null;

  init(): Promise<void>;
  applyBooks(upserts: Book[], removeIds?: string[]): Promise<void>;
  patchState(id: string, patch: Partial<BookState>): void;
  toggleFavorite(id: string): void;
  setPrefs(p: Partial<AppPrefs>): void;
  setSync(p: Partial<SyncStatus>): void;
  setAccount(a: Store['account']): void;
  setOfflineIds(ids: string[]): void;
  saveCollection(c: Partial<Collection> & { name: string }): Collection;
  deleteCollection(id: string): void;
  toggleInCollection(collectionId: string, bookId: string): void;
  showToast(msg: string): void;
}

function index(books: Book[]) {
  const byId = new Map<string, Book>();
  const haystack = new Map<string, string>();
  for (const b of books) {
    byId.set(b.id, b);
    haystack.set(b.id, norm(`${b.title} ${b.author} ${b.fileName}`));
  }
  return { byId, haystack };
}

let toastTimer = 0;

export const useStore = create<Store>((set, get) => ({
  ready: false,
  books: [],
  byId: new Map(),
  haystack: new Map(),
  states: {},
  collections: [],
  prefs: DEFAULT_PREFS,
  sync: { phase: 'idle', metaPending: 0, metaRunning: false },
  account: null,
  online: navigator.onLine,
  offlineIds: new Set(),
  toast: null,

  async init() {
    const d = await db();
    const [books, states, collections, prefs, lastSyncAt, files] = await Promise.all([
      d.getAll('books'),
      d.getAll('state'),
      d.getAll('collections'),
      kvGet<AppPrefs>('prefs'),
      kvGet<number>('lastSyncAt'),
      cachedFileIds(),
    ]);
    const st: Record<string, BookState> = {};
    for (const s of states) st[s.id] = s;
    set({
      ready: true,
      books,
      ...index(books),
      states: st,
      collections: collections.sort((a, b) => a.createdAt - b.createdAt),
      prefs: { ...DEFAULT_PREFS, ...prefs },
      offlineIds: new Set(files),
      sync: { ...get().sync, lastSyncAt, metaPending: books.filter((b) => b.meta === 'pending').length },
    });
    window.addEventListener('online', () => set({ online: true }));
    window.addEventListener('offline', () => set({ online: false }));
  },

  async applyBooks(upserts, removeIds = []) {
    if (!upserts.length && !removeIds.length) return;
    const map = new Map(get().byId);
    for (const id of removeIds) map.delete(id);
    for (const b of upserts) map.set(b.id, b);
    const books = Array.from(map.values());
    set({ books, ...index(books) });
    await putBooks(upserts);
    await deleteBooks(removeIds);
  },

  patchState(id, patch) {
    const next: BookState = { ...get().states[id], ...patch, id };
    set({ states: { ...get().states, [id]: next } });
    db().then((d) => d.put('state', next));
  },

  toggleFavorite(id) {
    get().patchState(id, { favorite: !get().states[id]?.favorite });
  },

  setPrefs(p) {
    const prefs = { ...get().prefs, ...p };
    set({ prefs });
    kvSet('prefs', prefs);
  },

  setSync(p) {
    set({ sync: { ...get().sync, ...p } });
  },
  setAccount(account) {
    set({ account });
  },
  setOfflineIds(ids) {
    set({ offlineIds: new Set(ids) });
  },

  saveCollection(c) {
    const existing = c.id ? get().collections.find((x) => x.id === c.id) : undefined;
    const col: Collection = existing
      ? { ...existing, ...c, id: existing.id }
      : { id: uid(), name: c.name, bookIds: c.bookIds || [], createdAt: Date.now() };
    set({ collections: existing ? get().collections.map((x) => (x.id === col.id ? col : x)) : [...get().collections, col] });
    db().then((d) => d.put('collections', col));
    return col;
  },
  deleteCollection(id) {
    set({ collections: get().collections.filter((c) => c.id !== id) });
    db().then((d) => d.delete('collections', id));
  },
  toggleInCollection(collectionId, bookId) {
    const col = get().collections.find((c) => c.id === collectionId);
    if (!col) return;
    const has = col.bookIds.includes(bookId);
    get().saveCollection({ ...col, bookIds: has ? col.bookIds.filter((b) => b !== bookId) : [...col.bookIds, bookId] });
  },

  showToast(msg) {
    set({ toast: msg });
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => set({ toast: null }), 3200);
  },
}));

export type ReadingStatus = 'unread' | 'reading' | 'finished';
export function statusOf(s?: BookState): ReadingStatus {
  if (s?.finishedAt) return 'finished';
  if (s?.lastOpenedAt && (s.progress || 0) > 0.001) return 'reading';
  return 'unread';
}
