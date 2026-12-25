import { GRAPH, loadConfig, parseFolderUrl } from '../config';
import type { DriveRoot } from '../types';
import { getToken } from './auth';
import { kvGet, kvSet } from './db';

// Read-only Microsoft Graph client. Only GET requests are ever issued: the app cannot
// modify or delete anything in OneDrive.

export class GraphError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function gget<T>(pathOrUrl: string, headers: Record<string, string> = {}, signal?: AbortSignal): Promise<T> {
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : GRAPH + pathOrUrl;
  for (let attempt = 0; ; attempt++) {
    const token = await getToken();
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, ...headers }, signal });
    if ((res.status === 429 || res.status === 503 || res.status === 504) && attempt < 4) {
      const wait = Number(res.headers.get('Retry-After')) || 2 ** attempt;
      await sleep(Math.min(wait, 30) * 1000);
      continue;
    }
    if (!res.ok) {
      let code = String(res.status);
      let message = res.statusText;
      try {
        const j = await res.json();
        code = j?.error?.code || code;
        message = j?.error?.message || message;
      } catch {
        /* non-JSON error */
      }
      throw new GraphError(res.status, code, message);
    }
    return (await res.json()) as T;
  }
}

/** Graph "shares" token for a URL: u! + unpadded base64url. */
export function encodeSharingUrl(url: string): string {
  const bytes = new TextEncoder().encode(url);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return 'u!' + btoa(bin).replace(/=+$/, '').replace(/\//g, '_').replace(/\+/g, '-');
}

interface RawItem {
  id: string;
  name: string;
  size?: number;
  webUrl?: string;
  eTag?: string;
  createdDateTime?: string;
  lastModifiedDateTime?: string;
  file?: { mimeType?: string };
  folder?: { childCount?: number };
  parentReference?: { driveId?: string };
  remoteItem?: { id: string; name?: string; webUrl?: string; folder?: object; parentReference?: { driveId?: string } };
}

export interface RemoteBook {
  driveId: string;
  itemId: string;
  name: string;
  path: string;
  size: number;
  webUrl?: string;
  eTag?: string;
  createdAt?: string;
  modifiedAt?: string;
}

const ROOT_KEY = 'driveRoot';
const ITEM_SELECT = 'id,name,webUrl,parentReference,folder';

/**
 * Locates the shared folder. Several strategies are tried because guest access differs
 * between tenants; the first that works is cached.
 */
export async function resolveRoot(force = false): Promise<DriveRoot> {
  const cfg = loadConfig();
  if (!cfg.folderUrl && !cfg.shareLink)
    throw new GraphError(400, 'folderNotConfigured', 'Nenurodytas bendrinamo aplanko adresas. Įrašykite jį skiltyje „Nustatymai → Ryšio nustatymai“.');
  const cacheKey = `${cfg.folderUrl}|${cfg.shareLink}`;
  if (!force) {
    const c = await kvGet<DriveRoot & { key: string }>(ROOT_KEY);
    if (c && c.key === cacheKey) return c;
  }
  const parsed = parseFolderUrl(cfg.folderUrl);
  const errors: string[] = [];
  const redeem = { Prefer: 'redeemSharingLinkIfNecessary' };
  const tries: Array<[string, () => Promise<DriveRoot | null>]> = [];

  const viaShare = (label: string, url: string) =>
    tries.push([
      label,
      async () => {
        const it = await gget<RawItem>(`/shares/${encodeSharingUrl(url)}/driveItem?$select=${ITEM_SELECT}`, redeem);
        if (!it.parentReference?.driveId) return null;
        return { driveId: it.parentReference.driveId, itemId: it.id, name: it.name, webUrl: it.webUrl, via: label };
      },
    ]);

  if (cfg.shareLink) viaShare('kvietimo nuoroda', cfg.shareLink);
  if (parsed) viaShare('aplanko adresas', parsed.directUrl);
  if (cfg.folderUrl) viaShare('pradinė nuoroda', cfg.folderUrl);
  if (parsed) {
    tries.push([
      'svetainės kelias',
      async () => {
        const drive = await gget<{ id: string }>(`/sites/${parsed.host}:${parsed.sitePath}:/drive?$select=id`);
        const p = parsed.folderPath ? `root:/${parsed.folderPath.split('/').map(encodeURIComponent).join('/')}` : 'root';
        const it = await gget<RawItem>(`/drives/${drive.id}/${p}?$select=${ITEM_SELECT}`);
        return { driveId: drive.id, itemId: it.id, name: it.name, webUrl: it.webUrl, via: 'svetainės kelias' };
      },
    ]);
    tries.push([
      '„Bendrinama su manimi“',
      async () => {
        const want = decodeURIComponent(parsed.directUrl).toLowerCase();
        const leaf = parsed.serverRelative.split('/').pop()!.toLowerCase();
        const r = await gget<{ value: RawItem[] }>(`/me/drive/sharedWithMe`);
        const hit =
          r.value.find((i) => decodeURIComponent(i.remoteItem?.webUrl || i.webUrl || '').toLowerCase() === want) ||
          r.value.find((i) => i.remoteItem?.folder && (i.remoteItem.name || i.name).toLowerCase() === leaf);
        const ri = hit?.remoteItem;
        if (!ri?.parentReference?.driveId) return null;
        return { driveId: ri.parentReference.driveId, itemId: ri.id, name: ri.name || hit!.name, webUrl: ri.webUrl, via: '„Bendrinama su manimi“' };
      },
    ]);
  }

  for (const [label, fn] of tries) {
    try {
      const root = await fn();
      if (root) {
        await kvSet(ROOT_KEY, { ...root, key: cacheKey });
        return root;
      }
      errors.push(`${label}: nerasta`);
    } catch (e) {
      if (e instanceof GraphError) errors.push(`${label}: ${e.status} ${e.code}`);
      else throw e; // auth / network errors should surface as they are
    }
  }
  throw new GraphError(404, 'folderNotResolved', `Nepavyko rasti bendrinamo aplanko per „Microsoft Graph“ (${errors.join('; ')}).`);
}

/** Recursively lists every .epub under the root, following @odata.nextLink pagination. */
export async function crawl(root: DriveRoot, onProgress: (found: number) => void, signal?: AbortSignal): Promise<RemoteBook[]> {
  const out: RemoteBook[] = [];
  const queue: Array<{ id: string; path: string }> = [{ id: root.itemId, path: '' }];
  const select = 'id,name,size,webUrl,eTag,createdDateTime,lastModifiedDateTime,file,folder';
  let active = 0;
  let failed: unknown = null;

  await new Promise<void>((resolve) => {
    const pump = () => {
      if (failed || (queue.length === 0 && active === 0)) return resolve();
      while (active < 4 && queue.length) {
        const folder = queue.shift()!;
        active++;
        (async () => {
          let url: string | undefined = `/drives/${root.driveId}/items/${folder.id}/children?$top=200&$select=${select}`;
          while (url) {
            const page: { value: RawItem[]; '@odata.nextLink'?: string } = await gget(url, {}, signal);
            for (const it of page.value) {
              if (it.folder) queue.push({ id: it.id, path: folder.path ? `${folder.path}/${it.name}` : it.name });
              else if (/\.epub$/i.test(it.name))
                out.push({
                  driveId: root.driveId,
                  itemId: it.id,
                  name: it.name,
                  path: folder.path,
                  size: it.size || 0,
                  webUrl: it.webUrl,
                  eTag: it.eTag,
                  createdAt: it.createdDateTime,
                  modifiedAt: it.lastModifiedDateTime,
                });
            }
            onProgress(out.length);
            url = page['@odata.nextLink'];
          }
        })()
          .catch((e) => (failed = e))
          .finally(() => {
            active--;
            pump();
          });
      }
    };
    pump();
  });
  if (failed) throw failed;
  return out;
}

/** Short-lived, pre-authenticated download URL (CORS-enabled; no Authorization header needed). */
export async function getDownloadUrl(driveId: string, itemId: string): Promise<string> {
  const it = await gget<Record<string, string>>(`/drives/${driveId}/items/${itemId}?$select=id,@microsoft.graph.downloadUrl`);
  const url = it['@microsoft.graph.downloadUrl'];
  if (!url) throw new GraphError(403, 'noDownloadUrl', 'Savininkas neleidžia atsisiųsti šio failo.');
  return url;
}

export async function downloadBlob(driveId: string, itemId: string, onProgress?: (ratio: number) => void, signal?: AbortSignal): Promise<Blob> {
  const url = await getDownloadUrl(driveId, itemId);
  const res = await fetch(url, { signal });
  if (!res.ok) throw new GraphError(res.status, 'downloadFailed', 'Nepavyko atsisiųsti knygos.');
  const total = Number(res.headers.get('Content-Length')) || 0;
  if (!res.body || !onProgress || !total) return new Blob([await res.arrayBuffer()], { type: 'application/epub+zip' });
  const reader = res.body.getReader();
  const chunks: BlobPart[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onProgress(got / total);
  }
  return new Blob(chunks, { type: 'application/epub+zip' });
}
