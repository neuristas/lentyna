import { loadConfig, parseFolderUrl } from '../config';
import { useStore } from '../store';
import type { Book } from '../types';
import { guessFromFileName, hashString } from './util';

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
}

export async function importCatalog(file: File): Promise<ImportResult> {
  const text = await file.text();
  let rows: Row[];
  if (/^\s*[[{]/.test(text)) {
    const j = JSON.parse(text);
    rows = Array.isArray(j) ? j : j.books;
    if (!Array.isArray(rows)) throw new Error('Neatpažintas katalogo failo formatas.');
  } else rows = parseCsv(text);

  const host = parseFolderUrl(loadConfig().folderUrl)?.host;
  const st = useStore.getState();
  const upserts: Book[] = [];
  const res: ImportResult = { added: 0, updated: 0, rejected: 0 };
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
    const id = `cat:${r.id || hashString(r.url).toString(36)}`;
    const old = st.byId.get(id);
    if (old) {
      res.updated++;
      upserts.push({ ...old, fileName: r.name, webUrl: r.url, path: r.path || old.path, size: r.size || old.size, modifiedAt: r.modified || old.modifiedAt });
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
      });
    }
  }
  await st.applyBooks(upserts);
  return res;
}
