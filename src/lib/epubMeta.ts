import type { Book } from '../types';
import { stripHtml } from './util';
import { Zip, type ByteSource } from './zip';

export interface ExtractedMeta {
  fields: Partial<Book>;
  cover?: Blob;
}

const MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
};

function resolvePath(base: string, href: string): string {
  let h = href.split('#')[0];
  try {
    h = decodeURIComponent(h);
  } catch {
    /* keep raw */
  }
  if (h.startsWith('/')) return h.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const seg of h.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.' && seg !== '') parts.push(seg);
  }
  return parts.join('/');
}

const els = (doc: Document | Element, name: string) => Array.from(doc.getElementsByTagNameNS('*', name));
const txt = (e?: Element) => (e?.textContent || '').replace(/\s+/g, ' ').trim();

/** Reads Dublin Core metadata and the cover image out of an EPUB (OPF 2 and 3). */
export async function extractMeta(src: ByteSource): Promise<ExtractedMeta> {
  const zip = await Zip.open(src);
  const containerEntry = zip.find('META-INF/container.xml');
  let opfPath = '';
  if (containerEntry) {
    const c = new DOMParser().parseFromString(await zip.text(containerEntry), 'application/xml');
    opfPath = els(c, 'rootfile')[0]?.getAttribute('full-path') || '';
  }
  let opfEntry = opfPath ? zip.find(opfPath) : undefined;
  if (!opfEntry) opfEntry = zip.entries.find((e) => /\.opf$/i.test(e.name));
  if (!opfEntry) throw new Error('EPUB be OPF aprašo');
  opfPath = opfEntry.name;
  const opf = new DOMParser().parseFromString(await zip.text(opfEntry), 'application/xml');

  const md = els(opf, 'metadata')[0] || opf.documentElement;
  const fields: Partial<Book> = {};
  const title = txt(els(md, 'title')[0]);
  if (title) fields.title = title;
  const creators = els(md, 'creator').map(txt).filter(Boolean);
  if (creators.length) fields.author = creators.join(', ');
  const desc = txt(els(md, 'description')[0]) ? stripHtml(els(md, 'description')[0].textContent || '') : '';
  if (desc) fields.description = desc;
  const lang = txt(els(md, 'language')[0]);
  if (lang) fields.language = lang;
  const publisher = txt(els(md, 'publisher')[0]);
  if (publisher) fields.publisher = publisher;
  const year = els(md, 'date').map(txt).join(' ').match(/\b(1[4-9]\d\d|20\d\d)\b/)?.[1];
  if (year) fields.year = year;
  const subjects = els(md, 'subject').map(txt).filter(Boolean);
  if (subjects.length) fields.subjects = subjects.slice(0, 8);

  // Cover lookup, most to least reliable.
  const items = els(opf, 'item');
  const isImg = (i?: Element | null) => !!i && /^image\//.test(i.getAttribute('media-type') || '');
  let coverItem: Element | undefined | null = items.find((i) => (i.getAttribute('properties') || '').split(/\s+/).includes('cover-image'));
  if (!coverItem) {
    const id = els(md, 'meta').find((m) => m.getAttribute('name') === 'cover')?.getAttribute('content');
    if (id) coverItem = items.find((i) => i.getAttribute('id') === id);
    if (coverItem && !isImg(coverItem)) coverItem = null;
  }
  if (!coverItem) coverItem = items.find((i) => isImg(i) && /cover/i.test(`${i.getAttribute('id')} ${i.getAttribute('href')}`));
  let coverPath = coverItem ? resolvePath(opfPath, coverItem.getAttribute('href') || '') : '';

  if (!coverPath) {
    // EPUB 2 <guide> cover page, or a manifest page named "cover": take its first image.
    const ref = els(opf, 'reference').find((r) => r.getAttribute('type') === 'cover')?.getAttribute('href');
    const pageHref = ref || items.find((i) => /cover|title/i.test(i.getAttribute('id') || '') && /html/.test(i.getAttribute('media-type') || ''))?.getAttribute('href');
    const pagePath = pageHref ? resolvePath(opfPath, pageHref) : '';
    const page = pagePath ? zip.find(pagePath) : undefined;
    if (page && page.size < 400_000) {
      const m = (await zip.text(page)).match(/<(?:img|image)[^>]+?(?:src|xlink:href|href)\s*=\s*["']([^"']+)["']/i);
      if (m) coverPath = resolvePath(pagePath, m[1]);
    }
  }

  let cover: Blob | undefined;
  const coverEntry = coverPath ? zip.find(coverPath) : undefined;
  if (coverEntry && coverEntry.size < 25_000_000) {
    const ext = coverPath.split('.').pop()!.toLowerCase();
    const raw = new Blob([(await zip.read(coverEntry)) as BlobPart], { type: MIME[ext] || 'image/jpeg' });
    cover = await shrink(raw);
  }
  return { fields, cover };
}

/** Downscales covers to shelf size so thousands of them fit comfortably in IndexedDB. */
async function shrink(blob: Blob, maxW = 480): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, maxW / bmp.width);
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.84));
    return out || blob;
  } catch {
    return blob;
  }
}
