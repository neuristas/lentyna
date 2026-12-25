import ePub, { EpubCFI } from 'epubjs';
import { ArrowLeft, Bookmark, ExternalLink, Highlighter, List, Minus, NotebookPen, Plus, Search, Trash2, Type, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Cover } from '../components/Cover';
import { IconButton, PrimaryButton, secondaryBtn, Sheet } from '../components/ui';
import { literataCss } from '../fonts';
import { db, kvGet, kvSet } from '../lib/db';
import { getBookBlob } from '../lib/files';
import { formatMinutes, pct, uid } from '../lib/util';
import { nav, useRoute } from '../nav';
import { useStore } from '../store';
import type { Annotation, ReaderPrefs } from '../types';

/* epub.js ships loose typings; its objects are treated as `any` at the boundary. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const THEMES = {
  light: { bg: '#ffffff', fg: '#1b1b1b', link: '#1f3d2e', ui: '#6b6b6b', name: 'Balta' },
  sepia: { bg: '#f4ecd8', fg: '#43362a', link: '#6b4a1f', ui: '#8a7a63', name: 'Sepija' },
  dark: { bg: '#000000', fg: '#c8c4ba', link: '#cdb277', ui: '#77746c', name: 'Tamsi' },
} as const;

const FONTS: Record<ReaderPrefs['font'], { name: string; css: string }> = {
  original: { name: 'Knygos', css: '' },
  literata: { name: 'Literata', css: "'Literata Variable', Georgia, serif" },
  serif: { name: 'Serif', css: "Georgia, 'Noto Serif', 'Times New Roman', serif" },
  sans: { name: 'Sans', css: "system-ui, -apple-system, Roboto, 'Segoe UI', sans-serif" },
};

const CHARS_PER_LOCATION = 1600;
const CHARS_PER_MINUTE = 1400; // ≈ 230 words per minute

function defaultPrefs(): ReaderPrefs {
  return { theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light', fontSize: 100, lineHeight: 1.55, margin: 8, font: 'original', flow: 'paginated' };
}

function buildCss(p: ReaderPrefs): string {
  const t = THEMES[p.theme];
  const f = FONTS[p.font].css;
  return `
${p.font === 'literata' ? literataCss() : ''}
html, body { background: ${t.bg} !important; color: ${t.fg} !important; }
body { font-size: ${p.fontSize}% !important; line-height: ${p.lineHeight} !important; ${f ? `font-family: ${f} !important;` : ''} -webkit-hyphens: auto; hyphens: auto; -webkit-tap-highlight-color: transparent; }
p, li, dd, dt, blockquote, div, span, td, th, em, i, b, strong, h1, h2, h3, h4, h5, h6 { color: inherit !important; background-color: transparent !important; ${f ? 'font-family: inherit !important;' : ''} }
p, li, dd, blockquote, div { line-height: inherit !important; }
a, a:link, a:visited { color: ${t.link} !important; }
img, svg, video { max-width: 100% !important; }
::selection { background: rgba(224, 182, 74, 0.42); }
`;
}

interface Loc {
  cfi: string;
  endCfi: string;
  index: number;
  progress: number;
  atEnd: boolean;
}
interface TocItem {
  label: string;
  href: string;
  depth: number;
  spineIndex: number;
}
interface Hit {
  cfi: string;
  excerpt: string;
}

export default function Reader({ id }: { id: string }) {
  const route = useRoute();
  const book = useStore((s) => s.byId.get(id));
  const [prefs, setPrefs] = useState<ReaderPrefs | null>(null);
  const [epub, setEpub] = useState<Any>(null);
  const [dl, setDl] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [chrome, setChrome] = useState(false);
  const [loc, setLoc] = useState<Loc | null>(null);
  const [toc, setToc] = useState<TocItem[]>([]);
  const [annos, setAnnos] = useState<Annotation[]>([]);
  const [locReady, setLocReady] = useState(false);
  const [selection, setSelection] = useState<{ cfi: string; text: string } | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [tocTab, setTocTab] = useState<'toc' | 'bookmarks' | 'notes'>('toc');
  const [scrub, setScrub] = useState<number | null>(null);

  const viewRef = useRef<HTMLDivElement>(null);
  const rend = useRef<Any>(null);
  const prefsRef = useRef<ReaderPrefs | null>(null);
  const locRef = useRef<Loc | null>(null);
  const annosRef = useRef<Annotation[]>([]);
  const chromeRef = useRef(false);
  const hlTap = useRef(0);
  const locReadyRef = useRef(false);
  const saveTimer = useRef(0);
  prefsRef.current = prefs;
  annosRef.current = annos;
  chromeRef.current = chrome;
  locReadyRef.current = locReady;

  const updatePrefs = (p: Partial<ReaderPrefs>) => {
    const next = { ...prefsRef.current!, ...p };
    setPrefs(next);
    kvSet('readerPrefs', next);
  };

  /* ---------- open the book ---------- */
  useEffect(() => {
    if (!book) return;
    let alive = true;
    let instance: Any = null;
    const ctl = new AbortController();
    (async () => {
      try {
        const d = await db();
        const [saved, list] = await Promise.all([kvGet<ReaderPrefs>('readerPrefs'), d.getAllFromIndex('annotations', 'bookId', id)]);
        if (!alive) return;
        setPrefs({ ...defaultPrefs(), ...saved });
        setAnnos(list.sort((a, b) => (a.progress || 0) - (b.progress || 0)));
        const cachedLocally = useStore.getState().offlineIds.has(id);
        if (!cachedLocally) setDl(0);
        const blob = await getBookBlob(book, (r) => alive && setDl(r), ctl.signal);
        const buf = await blob.arrayBuffer();
        if (!alive) return;
        instance = ePub(buf as Any);
        await instance.ready;
        if (!alive) return;

        const spineIndexOf = (href: string): number => {
          const path = href.split('#')[0];
          let item = instance.spine.get(path);
          if (!item) {
            const base = decodeURIComponent(path.split('/').pop() || '');
            item = instance.spine.spineItems.find((s: Any) => decodeURIComponent(s.href.split('/').pop() || '') === base);
          }
          return item ? item.index : -1;
        };
        const flat = (items: Any[], depth = 0): TocItem[] =>
          items.flatMap((i) => [{ label: (i.label || '').trim(), href: i.href, depth, spineIndex: spineIndexOf(i.href || '') }, ...flat(i.subitems || [], depth + 1)]);
        setToc(flat(instance.navigation?.toc || []));

        const savedLoc = await d.get('locations', id);
        if (savedLoc) {
          instance.locations.load(savedLoc);
          locReadyRef.current = true;
          setLocReady(true);
        } else {
          // Runs in the background; progress falls back to chapter position meanwhile.
          instance.locations.generate(CHARS_PER_LOCATION).then(() => {
            if (!alive) return;
            d.put('locations', instance.locations.save(), id);
            locReadyRef.current = true;
            setLocReady(true);
            rend.current?.reportLocation?.();
          }).catch(() => {
            /* book closed while measuring */
          });
        }
        setDl(null);
        setEpub(instance);
      } catch (e) {
        if (!alive) return;
        console.warn('[reader]', e);
        setError((e as Error).message || 'Nepavyko atverti knygos.');
      }
    })();
    return () => {
      alive = false;
      ctl.abort();
      try {
        instance?.destroy();
      } catch {
        /* already destroyed */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  /* ---------- rendition ---------- */
  const flow = prefs?.flow;
  useEffect(() => {
    if (!epub || !flow || !viewRef.current) return;
    const scrolled = flow === 'scrolled';
    const r = epub.renderTo(viewRef.current, {
      width: '100%',
      height: '100%',
      flow: scrolled ? 'scrolled' : 'paginated',
      manager: scrolled ? 'continuous' : 'default',
      spread: 'auto',
      minSpreadWidth: 1000,
      allowScriptedContent: false,
    });
    rend.current = r;
    const lastIndex = epub.spine.length - 1;

    r.hooks.content.register((contents: Any) => {
      const doc: Document = contents.document;
      const style = doc.createElement('style');
      style.id = 'lt-style';
      style.textContent = buildCss(prefsRef.current!);
      doc.head.appendChild(style);
      doc.addEventListener('selectionchange', () => {
        const s = doc.getSelection();
        if (!s || s.isCollapsed) setSelection(null);
      });
    });

    r.on('relocated', (l: Any) => {
      let progress: number;
      if (locReadyRef.current) progress = epub.locations.percentageFromCfi(l.start.cfi) || 0;
      else {
        const d = l.start.displayed || { page: 1, total: 1 };
        progress = (l.start.index + (d.page - 1) / Math.max(1, d.total)) / Math.max(1, epub.spine.length);
      }
      const atEnd = !!l.atEnd && l.end.index >= lastIndex;
      if (atEnd) progress = 1;
      const next: Loc = { cfi: l.start.cfi, endCfi: l.end.cfi, index: l.start.index, progress, atEnd };
      locRef.current = next;
      setLoc(next);
      clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => {
        const st = useStore.getState();
        st.patchState(id, {
          cfi: next.cfi,
          progress: Math.max(next.progress, 0.0015),
          lastOpenedAt: Date.now(),
          finishedAt: next.atEnd ? st.states[id]?.finishedAt || Date.now() : st.states[id]?.finishedAt,
        });
      }, 500);
    });

    r.on('selected', (cfiRange: string, contents: Any) => {
      const text = contents.window.getSelection()?.toString().trim() || '';
      if (text) setSelection({ cfi: cfiRange, text });
    });

    const hasSelection = (e: Any) => {
      const s = e.view?.getSelection?.();
      return !!s && !s.isCollapsed;
    };
    r.on('click', (e: MouseEvent) => {
      if ((e.target as Element)?.closest?.('a[href]') || hasSelection(e)) return;
      window.setTimeout(() => {
        if (Date.now() - hlTap.current < 300) return;
        if (chromeRef.current) return setChrome(false);
        const frame = (e.view as Window | null)?.frameElement;
        const x = e.clientX + (frame ? frame.getBoundingClientRect().left : 0);
        const w = window.innerWidth;
        if (!scrolled && x < w * 0.27) r.prev();
        else if (!scrolled && x > w * 0.73) r.next();
        else setChrome(true);
      }, 40);
    });

    let sx = 0;
    let sy = 0;
    let st = 0;
    r.on('touchstart', (e: TouchEvent) => {
      const t = e.changedTouches[0];
      sx = t.screenX;
      sy = t.screenY;
      st = Date.now();
    });
    r.on('touchend', (e: TouchEvent) => {
      if (scrolled || hasSelection(e)) return;
      const t = e.changedTouches[0];
      const dx = t.screenX - sx;
      const dy = t.screenY - sy;
      if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.4 && Date.now() - st < 900) {
        if (dx < 0) r.next();
        else r.prev();
      }
    });
    const key = (e: KeyboardEvent) => {
      if ((e.target as Element)?.closest?.('input,textarea')) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') r.next();
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') r.prev();
    };
    r.on('keyup', key);
    window.addEventListener('keyup', key);

    for (const a of annosRef.current) if (a.type === 'highlight') drawHighlight(r, a);

    const start = locRef.current?.cfi || useStore.getState().states[id]?.cfi;
    r.display(start || undefined).catch(() => r.display());
    useStore.getState().patchState(id, { lastOpenedAt: Date.now() });

    return () => {
      window.removeEventListener('keyup', key);
      clearTimeout(saveTimer.current);
      rend.current = null;
      try {
        r.destroy();
      } catch {
        /* ignore */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [epub, flow]);

  const drawHighlight = (r: Any, a: Annotation) => {
    try {
      r.annotations.highlight(
        a.cfi,
        { id: a.id },
        () => {
          hlTap.current = Date.now();
          setEditId(a.id);
          nav.openOverlay('note');
        },
        'lt-hl',
        { fill: a.note ? '#d99a3a' : '#e0b64a', 'fill-opacity': '0.38' },
      );
    } catch {
      /* invalid range for this rendition */
    }
  };

  /* ---------- live preference changes ---------- */
  const restyle = () => (rend.current?.getContents?.() || []).forEach((c: Any) => {
    const s = c.document?.getElementById('lt-style');
    if (s) s.textContent = buildCss(prefsRef.current!);
  });
  const theme = prefs?.theme;
  useEffect(restyle, [theme]);
  const layoutKey = prefs ? `${prefs.fontSize}|${prefs.lineHeight}|${prefs.font}` : '';
  const firstLayout = useRef(true);
  useEffect(() => {
    if (firstLayout.current || !rend.current) {
      if (rend.current) firstLayout.current = false;
      return;
    }
    restyle();
    const r = rend.current;
    const cfi = locRef.current?.cfi;
    try {
      r.clear();
      r.display(cfi);
    } catch {
      /* rendition not ready */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutKey, epub]);
  const margin = prefs?.margin;
  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        rend.current?.resize();
      } catch {
        /* not attached yet */
      }
    }, 60);
    return () => clearTimeout(t);
  }, [margin]);

  /* ---------- keep the screen awake while reading ---------- */
  useEffect(() => {
    let lock: Any = null;
    const acquire = () => (navigator as Any).wakeLock?.request('screen').then((l: Any) => (lock = l)).catch(() => {});
    acquire();
    const vis = () => document.visibilityState === 'visible' && acquire();
    document.addEventListener('visibilitychange', vis);
    return () => {
      document.removeEventListener('visibilitychange', vis);
      lock?.release?.();
    };
  }, []);

  /* ---------- derived ---------- */
  const chapter = useMemo(() => {
    if (!loc) return '';
    let before = '';
    let here = '';
    for (const t of toc) {
      if (t.spineIndex < 0) continue;
      if (t.spineIndex < loc.index) before = t.label;
      else if (t.spineIndex === loc.index && !here) here = t.label;
    }
    return here || before;
  }, [loc, toc]);

  const cmp = useCallback((a: string, b: string) => {
    try {
      return new (EpubCFI as Any)().compare(a, b) as number;
    } catch {
      return 0;
    }
  }, []);
  const pageBookmark = useMemo(
    () => (loc ? annos.find((a) => a.type === 'bookmark' && (a.cfi === loc.cfi || (cmp(a.cfi, loc.cfi) >= 0 && cmp(a.cfi, loc.endCfi) < 0))) : undefined),
    [annos, loc, cmp],
  );
  const remaining = locReady && loc && epub ? formatMinutes(((1 - loc.progress) * epub.locations.length() * CHARS_PER_LOCATION) / CHARS_PER_MINUTE) : '';

  /* ---------- annotations ---------- */
  const saveAnno = async (a: Annotation) => {
    await (await db()).put('annotations', a);
    setAnnos((list) => [...list.filter((x) => x.id !== a.id), a].sort((x, y) => (x.progress || 0) - (y.progress || 0)));
  };
  const deleteAnno = async (a: Annotation) => {
    await (await db()).delete('annotations', a.id);
    if (a.type === 'highlight') rend.current?.annotations.remove(a.cfi, 'highlight');
    setAnnos((list) => list.filter((x) => x.id !== a.id));
  };
  const toggleBookmark = () => {
    if (!loc) return;
    if (pageBookmark) return void deleteAnno(pageBookmark);
    void saveAnno({ id: uid(), bookId: id, type: 'bookmark', cfi: loc.cfi, label: chapter, progress: loc.progress, createdAt: Date.now() });
    useStore.getState().showToast('Žymė pridėta');
  };
  const clearSelection = () => {
    (rend.current?.getContents?.() || []).forEach((c: Any) => c.window?.getSelection()?.removeAllRanges());
    setSelection(null);
  };
  const highlight = (withNote: boolean) => {
    if (!selection) return;
    const a: Annotation = { id: uid(), bookId: id, type: 'highlight', cfi: selection.cfi, text: selection.text.slice(0, 1200), label: chapter, progress: loc?.progress, createdAt: Date.now() };
    void saveAnno(a);
    drawHighlight(rend.current, a);
    clearSelection();
    if (withNote) {
      setEditId(a.id);
      nav.openOverlay('note');
    }
  };

  const goTo = (target: string) => {
    nav.closeOverlay();
    setChrome(false);
    window.setTimeout(() => rend.current?.display(target), 60);
  };
  const goHref = (t: TocItem) => {
    const hash = t.href.split('#')[1];
    const item = t.spineIndex >= 0 ? epub.spine.get(t.spineIndex) : null;
    goTo(item ? item.href + (hash ? `#${hash}` : '') : t.href);
  };

  /* ---------- render ---------- */
  if (!book) return null;
  const T = THEMES[prefs?.theme || 'light'];
  const progress = scrub ?? loc?.progress ?? 0;
  const editing = annos.find((a) => a.id === editId);

  if (error)
    return (
      <div className="fixed inset-0 z-50 grid place-items-center bg-bg px-8 text-center">
        <div className="max-w-sm">
          <Cover book={book} className="mx-auto w-28" />
          <h2 className="mt-6 font-serif text-xl font-semibold">Knygos atverti nepavyko</h2>
          <p className="mt-2 text-[14px] leading-relaxed text-muted">{error}</p>
          <div className="mt-6 flex flex-col gap-3">
            {book.webUrl && (
              <a href={book.webUrl} target="_blank" rel="noopener noreferrer" className={secondaryBtn}>
                <ExternalLink size={17} /> Atverti OneDrive
              </a>
            )}
            <PrimaryButton onClick={nav.back}>Grįžti</PrimaryButton>
          </div>
        </div>
      </div>
    );

  return (
    <div className={`fixed inset-0 z-50 select-none ${prefs?.theme === 'dark' ? 'reader-dark dark' : ''}`} style={{ background: T.bg, color: T.fg }}>
      {/* page area */}
      <div
        className="absolute inset-0"
        style={{
          paddingTop: 'calc(env(safe-area-inset-top) + 14px)',
          paddingBottom: 'calc(env(safe-area-inset-bottom) + 30px)',
          paddingLeft: prefs?.margin ?? 8,
          paddingRight: prefs?.margin ?? 8,
        }}
      >
        <div ref={viewRef} className="mx-auto h-full w-full max-w-[1400px]" />
      </div>

      {/* loading */}
      {!epub && (
        <div className="anim-fade absolute inset-0 grid place-items-center" style={{ background: T.bg }}>
          <div className="w-56 text-center">
            <Cover book={book} className="mx-auto w-32" eager />
            <p className="mt-6 font-serif text-lg font-semibold">{book.title}</p>
            <p className="mt-2 text-[13px]" style={{ color: T.ui }}>
              {dl !== null && dl < 1 ? `Atsiunčiama iš „OneDrive“… ${Math.round(dl * 100)} %` : 'Atveriama…'}
            </p>
            <div className="mx-auto mt-3 h-[3px] w-40 overflow-hidden rounded-full" style={{ background: `${T.ui}33` }}>
              <div className="h-full rounded-full bg-[#b8975a] transition-[width]" style={{ width: `${Math.max(4, (dl ?? 1) * 100)}%` }} />
            </div>
            <button type="button" className="mt-8 text-[13px] underline" style={{ color: T.ui }} onClick={nav.back}>
              Atšaukti
            </button>
          </div>
        </div>
      )}

      {/* quiet footer */}
      {epub && (
        <div className="pb-safe pointer-events-none absolute inset-x-0 bottom-0 px-5 text-[11px]" style={{ color: T.ui }}>
          <div className="flex h-7 items-center justify-between gap-3">
            <span className="truncate">{chapter}</span>
            <span className="shrink-0 tabular-nums">
              {pct(loc?.progress)}
              {remaining && ` · ${remaining}`}
            </span>
          </div>
        </div>
      )}

      {/* selection actions */}
      {selection && (
        <div className="anim-rise absolute inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+40px)] z-10 flex justify-center px-4">
          <div className="flex items-center gap-1 rounded-full bg-[#1c2a23] p-1.5 text-[13px] text-[#f3eee0] shadow-2xl">
            <button type="button" className="flex h-10 items-center gap-2 rounded-full px-4 active:bg-white/10" onClick={() => highlight(false)}>
              <Highlighter size={16} /> Paryškinti
            </button>
            <button type="button" className="flex h-10 items-center gap-2 rounded-full px-4 active:bg-white/10" onClick={() => highlight(true)}>
              <NotebookPen size={16} /> Užrašas
            </button>
            <button type="button" aria-label="Atšaukti" className="grid h-10 w-10 place-items-center rounded-full active:bg-white/10" onClick={clearSelection}>
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {/* chrome */}
      {chrome && epub && (
        <>
          <div className="anim-fade pt-safe absolute inset-x-0 top-0 z-20 border-b border-line bg-surface/96 text-ink backdrop-blur-xl">
            <div className="flex h-14 items-center gap-1 px-2">
              <IconButton label="Uždaryti knygą" onClick={nav.back}>
                <ArrowLeft size={22} strokeWidth={1.8} />
              </IconButton>
              <div className="min-w-0 flex-1 px-1">
                <div className="truncate font-serif text-[15px] font-semibold">{book.title}</div>
                <div className="truncate text-xs text-muted">{book.author}</div>
              </div>
              <IconButton label="Ieškoti knygoje" onClick={() => nav.openOverlay('rsearch')}>
                <Search size={20} strokeWidth={1.7} />
              </IconButton>
              <IconButton label={pageBookmark ? 'Pašalinti žymę' : 'Pridėti žymę'} active={!!pageBookmark} onClick={toggleBookmark}>
                <Bookmark size={20} strokeWidth={1.7} fill={pageBookmark ? 'currentColor' : 'none'} />
              </IconButton>
            </div>
          </div>
          <div className="anim-fade pb-safe absolute inset-x-0 bottom-0 z-20 border-t border-line bg-surface/96 text-ink backdrop-blur-xl">
            <div className="mx-auto max-w-2xl px-5 pt-4 pb-2">
              <input
                type="range"
                min={0}
                max={1000}
                value={Math.round(progress * 1000)}
                disabled={!locReady}
                aria-label="Vieta knygoje"
                className="w-full"
                onChange={(e) => setScrub(Number(e.target.value) / 1000)}
                onPointerUp={() => {
                  if (scrub !== null) rend.current?.display(epub.locations.cfiFromPercentage(scrub));
                  setScrub(null);
                }}
                onKeyUp={() => {
                  if (scrub !== null) rend.current?.display(epub.locations.cfiFromPercentage(scrub));
                  setScrub(null);
                }}
              />
              <div className="mt-1 flex justify-between text-xs text-muted">
                <span className="tabular-nums">{pct(progress)}</span>
                <span>{locReady ? remaining : 'Skaičiuojama knygos apimtis…'}</span>
              </div>
              <div className="mt-2 flex justify-around">
                <button type="button" className="flex h-12 flex-1 items-center justify-center gap-2 text-[14px]" onClick={() => nav.openOverlay('toc')}>
                  <List size={19} strokeWidth={1.7} /> Turinys
                </button>
                <button type="button" className="flex h-12 flex-1 items-center justify-center gap-2 text-[14px]" onClick={() => nav.openOverlay('rsettings')}>
                  <Type size={19} strokeWidth={1.7} /> Išvaizda
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* sheets */}
      {route.overlay === 'toc' && (
        <Sheet tall>
          <div className="sticky top-0 z-10 flex gap-1 bg-surface px-4 pt-3 pb-2">
            {(
              [
                ['toc', 'Turinys'],
                ['bookmarks', 'Žymės'],
                ['notes', 'Užrašai'],
              ] as const
            ).map(([k, label]) => (
              <button key={k} type="button" aria-pressed={tocTab === k} onClick={() => setTocTab(k)} className={`h-10 flex-1 rounded-full text-sm ${tocTab === k ? 'bg-accent font-medium text-onaccent' : 'text-muted'}`}>
                {label}
              </button>
            ))}
          </div>
          <div className="px-2 pb-6">
            {tocTab === 'toc' &&
              (toc.length ? (
                toc.map((t, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => goHref(t)}
                    className={`block w-full rounded-xl py-3 pr-4 text-left text-[15px] leading-snug active:bg-raised ${t.label === chapter ? 'font-semibold text-accent dark:text-gold' : ''}`}
                    style={{ paddingLeft: 16 + t.depth * 18 }}
                  >
                    {t.label || '—'}
                  </button>
                ))
              ) : (
                <p className="px-4 py-6 text-sm text-muted">Ši knyga neturi turinio.</p>
              ))}
            {tocTab !== 'toc' &&
              (() => {
                const list = annos.filter((a) => (tocTab === 'bookmarks' ? a.type === 'bookmark' : a.type === 'highlight'));
                if (!list.length)
                  return <p className="px-4 py-6 text-sm leading-relaxed text-muted">{tocTab === 'bookmarks' ? 'Žymių dar nėra. Bakstelėkite žymės piktogramą viršuje.' : 'Pažymėkite tekstą, kad jį paryškintumėte arba pridėtumėte užrašą.'}</p>;
                return list.map((a) => (
                  <div key={a.id} className="flex items-start gap-1 border-b border-line/70">
                    <button type="button" onClick={() => goTo(a.cfi)} className="min-w-0 flex-1 px-4 py-3.5 text-left">
                      <div className="text-xs text-muted">
                        {a.label || 'Be skyriaus'} · {pct(a.progress)}
                      </div>
                      {a.text && <div className="clamp-4 mt-1 border-l-2 border-gold pl-3 font-serif text-[14.5px] leading-relaxed">{a.text}</div>}
                      {a.note && <div className="mt-1.5 text-[14px] leading-relaxed">{a.note}</div>}
                    </button>
                    {a.type === 'highlight' && (
                      <IconButton
                        label="Redaguoti užrašą"
                        className="mt-1.5 text-muted"
                        onClick={() => {
                          setEditId(a.id);
                          nav.swapOverlay('note');
                        }}
                      >
                        <NotebookPen size={17} />
                      </IconButton>
                    )}
                    <IconButton label="Ištrinti" className="mt-1.5 text-muted" onClick={() => deleteAnno(a)}>
                      <Trash2 size={17} />
                    </IconButton>
                  </div>
                ));
              })()}
          </div>
        </Sheet>
      )}

      {route.overlay === 'rsettings' && prefs && (
        <Sheet title="Išvaizda">
          <div className="space-y-6 px-5 pt-1 pb-7">
            <div className="flex gap-3">
              {(Object.keys(THEMES) as Array<keyof typeof THEMES>).map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={prefs.theme === k}
                  onClick={() => updatePrefs({ theme: k })}
                  className={`h-14 flex-1 rounded-2xl border-2 text-sm font-medium ${prefs.theme === k ? 'border-gold' : 'border-line'}`}
                  style={{ background: THEMES[k].bg, color: THEMES[k].fg }}
                >
                  {THEMES[k].name}
                </button>
              ))}
            </div>
            <Segmented label="Šriftas" value={prefs.font} options={(Object.keys(FONTS) as ReaderPrefs['font'][]).map((k) => [k, FONTS[k].name])} onChange={(v) => updatePrefs({ font: v })} />
            <Stepper label="Šrifto dydis" value={`${prefs.fontSize} %`} onMinus={() => updatePrefs({ fontSize: Math.max(70, prefs.fontSize - 10) })} onPlus={() => updatePrefs({ fontSize: Math.min(220, prefs.fontSize + 10) })} />
            <Stepper
              label="Eilučių tarpas"
              value={prefs.lineHeight.toFixed(2).replace('.', ',')}
              onMinus={() => updatePrefs({ lineHeight: Math.max(1.1, +(prefs.lineHeight - 0.15).toFixed(2)) })}
              onPlus={() => updatePrefs({ lineHeight: Math.min(2.3, +(prefs.lineHeight + 0.15).toFixed(2)) })}
            />
            <Stepper label="Paraštės" value={`${prefs.margin} px`} onMinus={() => updatePrefs({ margin: Math.max(0, prefs.margin - 8) })} onPlus={() => updatePrefs({ margin: Math.min(72, prefs.margin + 8) })} />
            <Segmented
              label="Vartymas"
              value={prefs.flow}
              options={[
                ['paginated', 'Puslapiais'],
                ['scrolled', 'Slinkimu'],
              ]}
              onChange={(v) => updatePrefs({ flow: v })}
            />
          </div>
        </Sheet>
      )}

      {route.overlay === 'rsearch' && epub && <SearchSheet epub={epub} onPick={goTo} />}

      {route.overlay === 'note' && editing && (
        <NoteSheet
          anno={editing}
          onSave={(note) => {
            const a = { ...editing, note: note.trim() || undefined };
            void saveAnno(a);
            rend.current?.annotations.remove(a.cfi, 'highlight');
            drawHighlight(rend.current, a);
            nav.closeOverlay();
          }}
          onDelete={() => {
            void deleteAnno(editing);
            nav.closeOverlay();
          }}
        />
      )}
    </div>
  );
}

function Stepper({ label, value, onMinus, onPlus }: { label: string; value: string; onMinus: () => void; onPlus: () => void }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-[15px]">{label}</span>
      <div className="flex items-center gap-1 rounded-full bg-bg p-1">
        <IconButton label={`${label}: mažinti`} onClick={onMinus} className="!h-10 !w-10">
          <Minus size={17} />
        </IconButton>
        <span className="w-16 text-center text-sm tabular-nums">{value}</span>
        <IconButton label={`${label}: didinti`} onClick={onPlus} className="!h-10 !w-10">
          <Plus size={17} />
        </IconButton>
      </div>
    </div>
  );
}

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Array<[T, string]>; onChange: (v: T) => void }) {
  return (
    <div>
      <div className="mb-2 text-[15px]">{label}</div>
      <div className="flex rounded-full bg-bg p-1">
        {options.map(([k, name]) => (
          <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)} className={`h-10 flex-1 rounded-full text-sm ${value === k ? 'bg-accent font-medium text-onaccent' : 'text-muted'}`}>
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

function NoteSheet({ anno, onSave, onDelete }: { anno: Annotation; onSave: (note: string) => void; onDelete: () => void }) {
  const [note, setNote] = useState(anno.note || '');
  return (
    <Sheet title="Užrašas">
      <div className="px-5 pt-1 pb-6">
        {anno.text && <blockquote className="clamp-4 border-l-2 border-gold pl-3 font-serif text-[14.5px] leading-relaxed text-muted">{anno.text}</blockquote>}
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={4} placeholder="Jūsų mintys…" className="mt-4 w-full resize-none rounded-2xl border border-line bg-bg p-4 text-[15px] leading-relaxed outline-none focus:border-gold" />
        <div className="mt-4 flex gap-3">
          <button type="button" className={`${secondaryBtn} !text-danger`} onClick={onDelete}>
            <Trash2 size={16} /> Ištrinti
          </button>
          <PrimaryButton className="flex-1" onClick={() => onSave(note)}>
            Išsaugoti
          </PrimaryButton>
        </div>
      </div>
    </Sheet>
  );
}

function SearchSheet({ epub, onPick }: { epub: Any; onPick: (cfi: string) => void }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const run = useRef(0);

  const search = async () => {
    const query = q.trim();
    if (query.length < 2) return;
    const me = ++run.current;
    setBusy(true);
    setDone(false);
    setHits([]);
    const all: Hit[] = [];
    for (const item of epub.spine.spineItems as Any[]) {
      if (run.current !== me || all.length >= 300) break;
      try {
        await item.load(epub.load.bind(epub));
        all.push(...(item.find(query) as Hit[]));
      } catch {
        /* skip unreadable section */
      } finally {
        item.unload();
      }
      if (run.current === me) setHits(all.slice(0, 300));
    }
    if (run.current === me) {
      setBusy(false);
      setDone(true);
    }
  };
  useEffect(() => () => void run.current++, []);

  return (
    <Sheet title="Paieška knygoje" tall>
      <div className="sticky top-0 z-10 bg-surface px-5 pb-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void search();
          }}
          className="flex h-12 items-center gap-3 rounded-2xl border border-line bg-bg px-4 focus-within:border-gold"
        >
          <Search size={18} className="shrink-0 text-muted" />
          <input autoFocus type="search" enterKeyHint="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Žodis ar frazė" className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none [&::-webkit-search-cancel-button]:hidden" />
          <button type="submit" className="text-sm font-medium text-accent dark:text-gold" disabled={busy}>
            {busy ? 'Ieškoma…' : 'Ieškoti'}
          </button>
        </form>
      </div>
      <div className="px-2 pb-6">
        {done && !hits.length && <p className="px-4 py-6 text-sm text-muted">Nieko nerasta.</p>}
        {hits.length > 0 && <p className="px-4 pb-1 text-xs text-muted">Rasta vietų: {hits.length}{hits.length >= 300 ? '+' : ''}</p>}
        {hits.map((h, i) => (
          <button key={i} type="button" onClick={() => onPick(h.cfi)} className="block w-full rounded-xl px-4 py-3 text-left font-serif text-[14.5px] leading-relaxed active:bg-raised">
            {h.excerpt.replace(/\s+/g, ' ').trim()}
          </button>
        ))}
      </div>
    </Sheet>
  );
}
