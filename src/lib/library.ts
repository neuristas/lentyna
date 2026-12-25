import { loadConfig, saveConfig } from '../config';
import { useStore } from '../store';
import type { Book } from '../types';
import { kvGet, kvSet } from './db';
import { guessFromFileName } from './util';

// Second source: a private library web server (e.g. on a Tailscale network) that holds the
// same folder. Its address is entered in Nustatymai and never appears in the source.
//
// Two ways of reading, chosen automatically:
//  • the server allows this site (CORS)  → books open in Lentyna's own reader, offline copies work
//  • it does not                         → its own reader page is shown inside Lentyna

export interface LibraryRow {
  id: number;
  path: string;
  format?: string;
  title?: string;
  author?: string;
  language?: string;
  size?: number;
  added_at?: string;
  genre?: string;
  genre2?: string;
  cover?: string | null;
}

const GENRES: Record<string, string> = {
  adventure: 'Nuotykiai', biography: 'Biografijos ir memuarai', business: 'Verslas ir finansai', children: 'Vaikams', classics: 'Klasika',
  crime: 'Detektyvai', education: 'Mokymas ir žinynai', fantasy: 'Fantasy', health: 'Sveikata ir gyvensena', historical: 'Istoriniai romanai',
  history: 'Istorija', horror: 'Siaubo', humor: 'Humoras', literary: 'Grožinė literatūra', philosophy: 'Filosofija ir religija',
  poetry: 'Poezija ir drama', society: 'Politika ir visuomenė', psychology: 'Psichologija', romance: 'Meilės romanai', science: 'Mokslas ir gamta',
  scifi: 'Mokslinė fantastika', selfhelp: 'Saviugda', thriller: 'Trileriai', travel: 'Kelionės', ya: 'Jaunimui', other: 'Kita',
};

/** Origin of the configured server, or '' when none is set. */
export function libraryOrigin(): string {
  try {
    const u = new URL(loadConfig().libraryUrl);
    return u.protocol === 'https:' ? u.origin : '';
  } catch {
    return '';
  }
}

export const libraryReaderUrl = (b: Book) => `${libraryOrigin()}/reader.html?id=${b.libId}`;
export const libraryFileUrl = (b: Book) => `${libraryOrigin()}/api/books/${b.libId}/file`;
export const libraryCoverUrl = (b: Book) => `${libraryOrigin()}/api/books/${b.libId}/cover`;
export const inLibrary = (b: Book) => b.libId !== undefined && !!libraryOrigin();
export const isEpub = (b: Book) => /\.epub$/i.test(b.fileName);

export const pathKey = (path: string, name: string) => (path ? `${path}/${name}` : name).normalize('NFC').toLowerCase();

let probe: { origin: string; ok: boolean; at: number } | null = null;

/** Does the server let this site read its responses? Remembered for a minute when it does not. */
export async function libraryDirect(): Promise<boolean> {
  const origin = libraryOrigin();
  if (!origin) return false;
  if (probe?.origin === origin && (probe.ok || Date.now() - probe.at < 60_000)) return probe.ok;
  let ok = false;
  try {
    ok = (await fetch(`${origin}/api/me`, { signal: AbortSignal.timeout(6000), credentials: 'omit' })).ok;
  } catch {
    /* blocked by CORS, or unreachable */
  }
  probe = { origin, ok, at: Date.now() };
  return ok;
}

export async function downloadFromLibrary(book: Book, onProgress?: (r: number) => void, signal?: AbortSignal): Promise<Blob> {
  const r = await fetch(libraryFileUrl(book), { signal, credentials: 'omit' });
  if (!r.ok) throw new Error(`Bibliotekos serveris atsakė ${r.status}.`);
  const total = Number(r.headers.get('content-length')) || book.size;
  if (!r.body) return r.blob();
  const parts: BlobPart[] = [];
  let got = 0;
  const reader = r.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value as BlobPart);
    got += value.length;
    if (total) onProgress?.(Math.min(1, got / total));
  }
  return new Blob(parts, { type: 'application/epub+zip' });
}

export interface LibraryResult {
  matched: number;
  added: number;
}

/** Links the server's books to those already on the shelf (same relative path) and adds the rest. */
export async function importLibrary(rows: LibraryRow[]): Promise<LibraryResult> {
  const st = useStore.getState();
  const byPath = new Map(st.books.map((b) => [pathKey(b.path, b.fileName), b]));
  const res: LibraryResult = { matched: 0, added: 0 };
  const upserts: Book[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (!Number.isInteger(r.id) || typeof r.path !== 'string' || !/\.(epub|pdf)$/i.test(r.path)) continue;
    const cut = r.path.lastIndexOf('/');
    const path = cut < 0 ? '' : r.path.slice(0, cut);
    const fileName = r.path.slice(cut + 1);
    const guess = guessFromFileName(fileName);
    // The server falls back to the bare file name when a book has no embedded title.
    const raw = !r.title || /^\d{1,3}\. /.test(r.title) || r.title === fileName.replace(/\.\w+$/, '');
    const link = {
      libId: r.id,
      libCover: !!r.cover,
      genre: [r.genre, r.genre2].map((g) => (g ? GENRES[g] || g : '')).filter(Boolean).join(', ') || undefined,
    };
    const old = byPath.get(pathKey(path, fileName));
    if (old) {
      res.matched++;
      seen.add(old.id);
      const better = old.meta !== 'done' && !raw ? { title: r.title!, author: r.author || old.author } : {};
      upserts.push({ ...old, ...link, language: old.language || r.language || undefined, ...better });
    } else {
      res.added++;
      const id = `lib:${r.id}`;
      seen.add(id);
      upserts.push({
        id, source: 'catalog', fileName, path, size: Number(r.size) || 0,
        addedAt: Date.parse(r.added_at || '') || Date.now(),
        ...guess, ...(raw ? {} : { title: r.title!, author: r.author || guess.author }),
        language: r.language || undefined, meta: 'done', ...link,
      });
    }
  }
  if (!upserts.length) throw new Error('Bibliotekos sąrašas tuščias.');
  const gone = st.books.filter((b) => b.libId !== undefined && !seen.has(b.id));
  await st.applyBooks(
    [...upserts, ...gone.filter((b) => !b.id.startsWith('lib:')).map((b) => ({ ...b, libId: undefined, libCover: undefined }))],
    gone.filter((b) => b.id.startsWith('lib:')).map((b) => b.id),
  );
  await kvSet('librarySyncAt', Date.now());
  return res;
}

export async function syncFromLibrary(): Promise<LibraryResult> {
  const r = await fetch(`${libraryOrigin()}/api/books`, { credentials: 'omit' });
  if (!r.ok) throw new Error(`Bibliotekos serveris atsakė ${r.status}.`);
  const j = await r.json();
  return importLibrary(Array.isArray(j) ? j : j.books);
}

/** Quiet refresh on start-up; does nothing unless the server allows direct access. */
export async function maybeSyncLibrary(maxAgeH = 6) {
  if (!navigator.onLine || !libraryOrigin()) return;
  if (Date.now() - ((await kvGet<number>('librarySyncAt')) || 0) < maxAgeH * 3_600_000) return;
  if (await libraryDirect()) await syncFromLibrary().catch((e) => console.warn('[library]', e));
}

/** Remembers the server a list came from, unless one is already configured. */
export function adoptLibrary(origin: unknown) {
  if (typeof origin !== 'string' || libraryOrigin()) return;
  try {
    const u = new URL(origin);
    if (u.protocol === 'https:') saveConfig({ ...loadConfig(), libraryUrl: u.origin });
  } catch {
    /* ignore */
  }
}
