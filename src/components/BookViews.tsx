import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { Check, Heart } from 'lucide-react';
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { pct } from '../lib/util';
import { nav } from '../nav';
import { statusOf, useStore } from '../store';
import type { Book } from '../types';
import { Cover } from './Cover';
import { ProgressBar } from './ui';

export const BookCard = memo(function BookCard({ book }: { book: Book }) {
  const st = useStore((s) => s.states[book.id]);
  const status = statusOf(st);
  return (
    <button type="button" onClick={() => nav.openBook(book.id)} className="book-tap block w-full text-left" aria-label={`${book.title}${book.author ? `, ${book.author}` : ''}`}>
      <div className="relative">
        <Cover book={book} />
        {st?.favorite && (
          <span className="absolute top-1.5 right-1.5 grid h-6 w-6 place-items-center rounded-full bg-black/45 text-[#f3e6c4] backdrop-blur-sm">
            <Heart size={12} fill="currentColor" />
          </span>
        )}
        {status === 'finished' && (
          <span className="absolute right-1.5 bottom-1.5 grid h-6 w-6 place-items-center rounded-full bg-accent text-onaccent ring-1 ring-white/20">
            <Check size={13} strokeWidth={2.6} />
          </span>
        )}
      </div>
      <div className="mt-2 h-[3px]">{status === 'reading' && <ProgressBar value={st?.progress || 0} />}</div>
      <div className="clamp-2 mt-1.5 font-serif text-[13.5px] leading-snug font-medium sm:text-[14.5px]">{book.title}</div>
      <div className="mt-0.5 truncate text-xs text-muted">{book.author || '\u00A0'}</div>
    </button>
  );
});

export const BookRow = memo(function BookRow({ book }: { book: Book }) {
  const st = useStore((s) => s.states[book.id]);
  const status = statusOf(st);
  return (
    <button type="button" onClick={() => nav.openBook(book.id)} className="book-tap flex h-[92px] w-full items-center gap-4 border-b border-line/70 text-left">
      <Cover book={book} className="h-[76px] w-auto shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="clamp-2 font-serif text-[15px] leading-snug font-medium">{book.title}</div>
        <div className="mt-0.5 truncate text-[13px] text-muted">{book.author || 'Autorius nenurodytas'}</div>
        {status === 'reading' && (
          <div className="mt-1.5 flex items-center gap-2">
            <ProgressBar value={st?.progress || 0} className="w-24" />
            <span className="text-[11px] text-muted">{pct(st?.progress)}</span>
          </div>
        )}
      </div>
      {st?.favorite && <Heart size={15} className="shrink-0 text-gold" fill="currentColor" />}
      {status === 'finished' && <Check size={16} className="shrink-0 text-gold" />}
    </button>
  );
});

function columnsFor(w: number): number {
  if (w < 330) return 2;
  if (w < 560) return 3;
  if (w < 760) return 4;
  if (w < 1000) return 5;
  if (w < 1240) return 6;
  if (w < 1500) return 7;
  return 8;
}

/** Window-virtualised shelf: only the rows on screen exist in the DOM. */
export function VirtualBooks({ books, view = 'grid' }: { books: Book[]; view?: 'grid' | 'list' }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [margin, setMargin] = useState(0);

  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => {
      setWidth(el.clientWidth);
      setMargin(Math.round(el.getBoundingClientRect().top + window.scrollY));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(document.body);
    return () => ro.disconnect();
  }, []);

  const cols = view === 'list' ? 1 : columnsFor(width);
  const gap = width >= 760 ? 24 : 16;
  const colW = (width - gap * (cols - 1)) / cols;
  const rowH = view === 'list' ? 92 : Math.round(colW * 1.5 + 66 + gap);
  const rows = Math.ceil(books.length / cols);

  const v = useWindowVirtualizer({ count: width ? rows : 0, estimateSize: () => rowH, overscan: 3, scrollMargin: margin });
  useEffect(() => v.measure(), [rowH, v]);

  return (
    <div ref={ref} className="relative w-full" style={{ height: width ? v.getTotalSize() : 0 }}>
      {v.getVirtualItems().map((row) => (
        <div
          key={row.key}
          className={view === 'list' ? 'absolute top-0 left-0 w-full' : 'absolute top-0 left-0 grid w-full'}
          style={{ transform: `translateY(${row.start - margin}px)`, height: rowH, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, columnGap: gap }}
        >
          {books.slice(row.index * cols, row.index * cols + cols).map((b) => (view === 'list' ? <BookRow key={b.id} book={b} /> : <BookCard key={b.id} book={b} />))}
        </div>
      ))}
    </div>
  );
}

export function BookStrip({ books }: { books: Book[] }) {
  return (
    <div className="no-scrollbar -mx-5 flex snap-x scroll-px-5 gap-4 overflow-x-auto px-5 pb-2 lg:-mx-10 lg:scroll-px-10 lg:gap-6 lg:px-10">
      {books.map((b) => (
        <div key={b.id} className="w-[29vw] max-w-[150px] min-w-[104px] shrink-0 snap-start">
          <BookCard book={b} />
        </div>
      ))}
    </div>
  );
}
