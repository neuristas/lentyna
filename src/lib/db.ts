import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Annotation, Book, BookState, Collection } from '../types';

interface Schema extends DBSchema {
  books: { key: string; value: Book };
  covers: { key: string; value: Blob };
  files: { key: string; value: { id: string; blob: Blob; size: number; savedAt: number } };
  state: { key: string; value: BookState };
  annotations: { key: string; value: Annotation; indexes: { bookId: string } };
  collections: { key: string; value: Collection };
  locations: { key: string; value: string };
  kv: { key: string; value: unknown };
}

let dbp: Promise<IDBPDatabase<Schema>> | null = null;

export function db() {
  if (!dbp) {
    dbp = openDB<Schema>('lentyna', 1, {
      upgrade(d) {
        d.createObjectStore('books', { keyPath: 'id' });
        d.createObjectStore('covers');
        d.createObjectStore('files', { keyPath: 'id' });
        d.createObjectStore('state', { keyPath: 'id' });
        const a = d.createObjectStore('annotations', { keyPath: 'id' });
        a.createIndex('bookId', 'bookId');
        d.createObjectStore('collections', { keyPath: 'id' });
        d.createObjectStore('locations');
        d.createObjectStore('kv');
      },
    });
  }
  return dbp;
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  return (await (await db()).get('kv', key)) as T | undefined;
}
export async function kvSet(key: string, value: unknown) {
  await (await db()).put('kv', value, key);
}

export async function putBooks(books: Book[]) {
  if (!books.length) return;
  const tx = (await db()).transaction('books', 'readwrite');
  for (const b of books) tx.store.put(b);
  await tx.done;
}

export async function deleteBooks(ids: string[]) {
  if (!ids.length) return;
  const tx = (await db()).transaction(['books', 'covers', 'files', 'locations'], 'readwrite');
  for (const id of ids) {
    tx.objectStore('books').delete(id);
    tx.objectStore('covers').delete(id);
    tx.objectStore('files').delete(id);
    tx.objectStore('locations').delete(id);
  }
  await tx.done;
}

export async function cachedFileIds(): Promise<string[]> {
  return (await (await db()).getAllKeys('files')) as string[];
}

export async function clearBookFiles() {
  const d = await db();
  await d.clear('files');
}

export async function wipeEverything() {
  if (dbp) (await dbp).close();
  dbp = null;
  await new Promise<void>((res) => {
    const r = indexedDB.deleteDatabase('lentyna');
    r.onsuccess = r.onerror = r.onblocked = () => res();
  });
}
