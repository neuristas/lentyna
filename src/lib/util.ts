export const now = () => Date.now();

export function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[„“”"'’`]/g, '')
    .trim();
}

const collator = new Intl.Collator('lt', { sensitivity: 'base', numeric: true });
export const compareLt = (a: string, b: string) => collator.compare(a, b);

/** Lithuanian plural: 1 knyga, 2 knygos, 10 knygų, 21 knyga. */
export function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} ${one}`;
  if (m10 >= 2 && (m100 < 10 || m100 >= 20)) return `${n} ${few}`;
  return `${n} ${many}`;
}
export const booksCount = (n: number) => plural(n, 'knyga', 'knygos', 'knygų');

export function formatSize(bytes: number): string {
  if (!bytes) return '—';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2).replace('.', ',')} GB`;
}

export function formatAgo(ts?: number): string {
  if (!ts) return 'niekada';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'ką tik';
  const m = Math.round(s / 60);
  if (m < 60) return `prieš ${m} min.`;
  const h = Math.round(m / 60);
  if (h < 24) return `prieš ${h} val.`;
  const d = Math.round(h / 24);
  if (d < 30) return `prieš ${d} d.`;
  return new Date(ts).toLocaleDateString('lt-LT');
}

export function formatMinutes(min: number): string {
  if (!isFinite(min) || min <= 0) return '';
  if (min < 1) return 'liko mažiau nei 1 min.';
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (h === 0) return `liko ~${m} min.`;
  return `liko ~${h} val.${m ? ` ${m} min.` : ''}`;
}

export const pct = (p?: number) => `${Math.round((p || 0) * 100)}\u00A0%`;

const LANGS: Record<string, string> = {
  lt: 'Lietuvių', en: 'Anglų', ru: 'Rusų', pl: 'Lenkų', de: 'Vokiečių', fr: 'Prancūzų',
  es: 'Ispanų', it: 'Italų', lv: 'Latvių', la: 'Lotynų', uk: 'Ukrainiečių', sv: 'Švedų',
  no: 'Norvegų', da: 'Danų', fi: 'Suomių', et: 'Estų', pt: 'Portugalų', nl: 'Olandų',
};
export function languageName(code?: string): string {
  if (!code) return '';
  const k = code.toLowerCase().split(/[-_]/)[0];
  return LANGS[k] || code;
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function uid(): string {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Provisional title/author from a file name, used only until real EPUB metadata is read. */
/**
 * File names in the library come in a few habits, all of which should read naturally:
 *   "Coelho, Paulo - Alchemikas.epub"
 *   "032. Stanislaw Lem - Futurologų kongresas (1995).epub"
 *   "SK.35.Stephen.King.-.Zalioji.mylia.1999.LT.epub"
 */
export function guessFromFileName(fileName: string): { title: string; author: string; year?: string } {
  let base = fileName.replace(/\.epub$/i, '').replace(/_/g, ' ');
  if (!/\s/.test(base.trim()) && (base.match(/\./g) || []).length >= 3) base = base.replace(/(^|[.\s-])(\p{Lu})\.\./gu, '$1$2\u0000 ').replace(/(\p{Lu})\.\./gu, '$1\u0000 ').replace(/\.+/g, ' ').replace(/\u0000/g, '.');
  base = base.replace(/\s+/g, ' ').trim();
  // Series numbering such as "032. " or "SK 35 ".
  base = base.replace(/^(?:\d{1,3}\. ?|[A-Z]{2} \d{1,3} )(?=\S)/, '');
  let year: string | undefined;
  base = base.replace(/ LT$/, '').replace(/(?<![-–—]) (?:\((1[89]\d\d|20\d\d)\)|(1[89]\d\d|20\d\d))$/, (_m, a, b) => ((year = a || b), '')).trim();
  const parts = base.split(/\s+[-–—]\s+/);
  const r = parts.length >= 2 ? { author: parts[0].trim(), title: parts.slice(1).join(' – ').trim() } : { title: base, author: '' };
  return year ? { ...r, year } : r;
}

export async function pool<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  let i = 0;
  const run = async () => {
    while (i < items.length) {
      const item = items[i++];
      await worker(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
}

export function stripHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('br,p,div,li').forEach((el) => el.append('\n'));
  return (doc.body.textContent || '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();
}
