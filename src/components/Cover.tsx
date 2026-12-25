import { useEffect, useState } from 'react';
import { db } from '../lib/db';
import { inLibrary, libraryCoverUrl } from '../lib/library';
import { hashString } from '../lib/util';
import type { Book } from '../types';

// Small LRU of object URLs so scrolling a 10,000-book shelf never holds more than a few
// hundred decoded covers.
const cache = new Map<string, string>();
const MAX = 500;

async function loadCover(key: string, id: string): Promise<string | undefined> {
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const blob = await (await db()).get('covers', id);
  if (!blob) return undefined;
  const existing = cache.get(key);
  if (existing) return existing;
  const url = URL.createObjectURL(blob);
  cache.set(key, url);
  if (cache.size > MAX) {
    const [oldKey, oldUrl] = cache.entries().next().value!;
    cache.delete(oldKey);
    URL.revokeObjectURL(oldUrl);
  }
  return url;
}

export function clearCoverCache() {
  cache.forEach((u) => URL.revokeObjectURL(u));
  cache.clear();
}

export function useCover(book: Book): string | undefined {
  const key = `${book.id}|${book.eTag || ''}|${book.meta}`;
  const [url, setUrl] = useState<string | undefined>(() => (book.hasCover ? cache.get(key) : undefined));
  useEffect(() => {
    if (!book.hasCover) return setUrl(undefined);
    let alive = true;
    loadCover(key, book.id).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [key, book.id, book.hasCover]);
  return url;
}

const PALETTE = [
  ['#1f3d2e', '#d9c391'],
  ['#1b2a41', '#d9c391'],
  ['#4a2028', '#e3cfa3'],
  ['#2c2b29', '#cdb277'],
  ['#3b4a3f', '#eadfc4'],
  ['#5b4a2e', '#f1e6cc'],
  ['#22383f', '#d9c391'],
];

export function Cover({ book, className = '', eager = false }: { book: Book; className?: string; eager?: boolean }) {
  const local = useCover(book);
  const [failed, setFailed] = useState(false);
  const url = local || (!book.hasCover && book.libCover && !failed && inLibrary(book) ? libraryCoverUrl(book) : undefined);
  if (url)
    return (
      <div className={`cover ${className}`}>
        <img src={url} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" draggable={false} onError={() => setFailed(true)} />
      </div>
    );
  const [bg, fg] = PALETTE[hashString(book.title + book.author) % PALETTE.length];
  return (
    <div className={`cover ${className}`} style={{ background: bg, color: fg }} aria-hidden>
      <div className="absolute inset-[5%] flex flex-col rounded-[2px] border px-[8%] py-[10%] text-center" style={{ borderColor: `${fg}55` }}>
        <div className="mx-auto mb-[8%] h-px w-[28%]" style={{ background: fg }} />
        <div className="ph-title clamp-5 text-[#f6efdd]">{book.title}</div>
        <div className="flex-1" />
        {book.author && <div className="ph-author clamp-2">{book.author}</div>}
      </div>
    </div>
  );
}
