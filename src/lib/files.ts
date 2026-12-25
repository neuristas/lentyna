import { useStore } from '../store';
import type { Book } from '../types';
import { cachedFileIds, db } from './db';
import { extractMeta } from './epubMeta';
import { downloadBlob } from './graph';
import { downloadFromLibrary, inLibrary, isEpub, libraryDirect } from './library';
import { blobSource } from './zip';

export class UnavailableError extends Error {}

async function remember(book: Book, blob: Blob) {
  const d = await db();
  try {
    await navigator.storage?.persist?.();
    await d.put('files', { id: book.id, blob, size: blob.size, savedAt: Date.now() });
    useStore.getState().setOfflineIds(await cachedFileIds());
  } catch (e) {
    console.warn('Nepavyko išsaugoti knygos vietinėje talpykloje', e);
  }
}

/** Returns the EPUB: from the local cache if present, otherwise on demand from OneDrive. */
export async function getBookBlob(book: Book, onProgress?: (r: number) => void, signal?: AbortSignal): Promise<Blob> {
  const d = await db();
  const cached = await d.get('files', book.id);
  if (cached) return cached.blob;
  if (inLibrary(book) && isEpub(book) && navigator.onLine && (await libraryDirect())) {
    const blob = await downloadFromLibrary(book, onProgress, signal);
    if (useStore.getState().prefs.keepOffline) await remember(book, blob);
    return blob;
  }
  if (book.source !== 'graph' || !book.driveId || !book.itemId)
    throw new UnavailableError('Ši knyga įtraukta iš katalogo – tiesioginis skaitymas galimas tik prisijungus per „Microsoft Graph“ arba pridėjus atsisiųstą failą.');
  if (!navigator.onLine) throw new UnavailableError('Knyga dar neatsisiųsta, o interneto ryšio nėra.');
  const blob = await downloadBlob(book.driveId, book.itemId, onProgress, signal);
  if (useStore.getState().prefs.keepOffline) await remember(book, blob);
  return blob;
}

export async function saveOffline(book: Book, onProgress?: (r: number) => void) {
  const blob = await getBookBlob(book, onProgress);
  if (!useStore.getState().offlineIds.has(book.id)) await remember(book, blob);
}

export async function removeOffline(id: string) {
  const d = await db();
  await d.delete('files', id);
  useStore.getState().setOfflineIds(await cachedFileIds());
}

/**
 * Catalog-mode helper: attaches a copy the user already downloaded from OneDrive to an
 * existing catalog entry, so it can be read in-app and its real metadata/cover extracted.
 */
export async function attachLocalFile(book: Book, file: File) {
  const { fields, cover } = await extractMeta(blobSource(file));
  const d = await db();
  if (cover) await d.put('covers', cover, book.id);
  await remember(book, file);
  await useStore.getState().applyBooks([{ ...book, ...fields, size: book.size || file.size, hasCover: !!cover, meta: 'done' }]);
}
