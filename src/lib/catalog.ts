import { loadConfig, parseFolderUrl } from '../config';
import { useStore } from '../store';
import type { Book } from '../types';
import { db } from './db';
import { adoptLibrary, importLibrary, pathKey, type LibraryRow } from './library';
import { guessFromFileName, hashString } from './util';
import { blobSource, Zip } from './zip';

// Fallback for when guest access rules prevent Microsoft Graph: a catalog exported from the
// OneDrive web page itself (tools/export-catalog.js), i.e. real file names with the exact
// per-file URLs SharePoint reports. Nothing is invented: rows without a valid URL on the
// library's own host are rejected.

interface Row {
  name: string;
  url: string;
  path?: string;
  size?: number;
  created?: string;
  modified?: string;
  id?: string;
  /** Version 2 (tools/export-covers.js): details read from the EPUB itself. */
  meta?: Partial<Pick<Book, (typeof META_KEYS)[number]>>;
  cover?: boolean;
}

const META_KEYS = ['title', 'author', 'description', 'language', 'publisher', 'year', 'subjects'] as const;

/** Embedded titles are sometimes placeholders or garbled; then the file name is the better source. */
function usable(v: unknown): boolean {
  if (Array.isArray(v)) return v.length > 0;
  return typeof v === 'string' && /\p{L}|\d/u.test(v) && !v.includes('\uFFFD') && !/^(unknown|untitled|none|n\/a|nežinomas|be pavadinimo)( author)?$/i.test(v.trim());
}

function metaFields(r: Row): Partial<Book> {
  const out: Record<string, unknown> = {};
  for (const k of META_KEYS) if (usable(r.meta?.[k])) out[k] = r.meta![k];
  // Converted files often carry the bare file name as title and no author: parse the name instead.
  if (!out.author) delete out.title;
  const guess = guessFromFileName(r.name);
  return { ...guess, ...out, author: (out.author as string) || guess.author, year: guess.year || out.year } as Partial<Book>;
}

function parseCsv(text: string): Row[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return [];
  const sep = (lines[0].match(/;/g) || []).length > (lines[0].match(/,/g) || []).length ? ';' : ',';
  const split = (l: string) => {
    const out: string[] = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (q) {
        if (ch === '"' && l[i + 1] === '"') (cur += '"'), i++;
        else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === sep) out.push(cur), (cur = '');
      else cur += ch;
    }
    out.push(cur);
    return out.map((s) => s.trim());
  };
  const head = split(lines[0]).map((h) => h.toLowerCase());
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const ci = { name: col('name', 'pavadinimas', 'failas', 'file'), url: col('url', 'nuoroda', 'weburl', 'link'), size: col('size', 'dydis'), modified: col('modified', 'pakeista'), path: col('path', 'aplankas') };
  if (ci.name < 0 || ci.url < 0) throw new Error('CSV faile turi būti stulpeliai „name“ ir „url“.');
  return lines.slice(1).map((l) => {
    const c = split(l);
    return { name: c[ci.name], url: c[ci.url], size: Number(c[ci.size]) || 0, modified: c[ci.modified], path: c[ci.path] };
  });
}

export interface ImportResult {
  added: number;
  updated: number;
  rejected: number;
  covers: number;
}

export async function importCatalog(file: File, onProgress?: (done: number, total: number) => void): Promise<ImportResult> {
  // „lentyna-virseliai.zip“ = the same catalog plus one small JPEG per book. It is read entry
  // by entry, so a ~100 MB archive never has to fit in a phone's memory.
  const isZip = new Uint8Array(await file.slice(0, 2).arrayBuffer()).join() === '80,75';
  const zip = isZip ? await Zip.open(blobSource(file)) : null;
  const listing = zip?.find('lentyna-katalogas.json');
  if (zip && !listing) throw new Error('ZIP faile nėra Lentynos katalogo.');
  const text = zip && listing ? await zip.text(listing) : await file.text();
  let rows: Row[];
  if (/^\s*[[{]/.test(text)) {
    const j = JSON.parse(text);
    if (j?.source === 'lentyna-library') {
      const r = await importLibrary(j.books as LibraryRow[]);
      adoptLibrary(j.origin);
      return { added: r.added, updated: r.matched, rejected: 0, covers: 0 };
    }
    rows = Array.isArray(j) ? j : j.books;
    if (!Array.isArray(rows)) throw new Error('Neatpažintas katalogo failo formatas.');
  } else rows = parseCsv(text);

  const host = parseFolderUrl(loadConfig().folderUrl)?.host;
  const st = useStore.getState();
  // A book first seen through the library server keeps its id, and with it the reading progress.
  const known = new Map(st.books.filter((b) => b.source === 'catalog').map((b) => [pathKey(b.path, b.fileName), b.id]));
  const upserts: Book[] = [];
  const res: ImportResult = { added: 0, updated: 0, rejected: 0, covers: 0 };
  const covers: { id: string; entry: string }[] = [];
  for (const r of rows) {
    let ok = false;
    try {
      const u = new URL(r.url);
      ok = u.protocol === 'https:' && (!host || u.host === host || u.host.endsWith('.sharepoint.com')) && /\.epub$/i.test(r.name || '');
    } catch {
      ok = false;
    }
    if (!ok) {
      res.rejected++;
      continue;
    }
    const id = known.get(pathKey(r.path || '', r.name)) || `cat:${r.id || hashString(r.url).toString(36)}`;
    const old = st.byId.get(id);
    const extra: Partial<Book> = r.meta ? { ...metaFields(r), meta: 'done' } : {};
    if (zip && r.cover && r.id) covers.push({ id, entry: `covers/${r.id}.jpg` });
    if (old) {
      res.updated++;
      upserts.push({ ...old, fileName: r.name, webUrl: r.url, path: r.path || old.path, size: r.size || old.size, modifiedAt: r.modified || old.modifiedAt, ...extra });
    } else {
      res.added++;
      upserts.push({
        id,
        source: 'catalog',
        fileName: r.name,
        path: r.path || '',
        size: Number(r.size) || 0,
        webUrl: r.url,
        modifiedAt: r.modified,
        addedAt: r.created ? Date.parse(r.created) || Date.now() : Date.now(),
        ...guessFromFileName(r.name),
        meta: 'unavailable',
        ...extra,
      });
    }
  }
  if (zip && covers.length) {
    const d = await db();
    const saved = new Set<string>();
    for (let i = 0; i < covers.length; i += 100) {
      const batch: { id: string; blob: Blob }[] = [];
      for (const c of covers.slice(i, i + 100)) {
        const e = zip.find(c.entry);
        if (e) batch.push({ id: c.id, blob: new Blob([(await zip.read(e)) as BlobPart], { type: 'image/jpeg' }) });
      }
      const tx = d.transaction('covers', 'readwrite');
      for (const c of batch) {
        tx.store.put(c.blob, c.id);
        saved.add(c.id);
      }
      await tx.done;
      onProgress?.(Math.min(i + 100, covers.length), covers.length);
    }
    for (const b of upserts) if (saved.has(b.id)) b.hasCover = true;
    res.covers = saved.size;
    await navigator.storage?.persist?.();
  }
  await st.applyBooks(upserts);
  return res;
}
